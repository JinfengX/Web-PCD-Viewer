// WebGL2 point cloud viewer with arcball rotation and panning/zoom.

function clamp(v, a, b) { return Math.max(a, Math.min(b, v)); }

function vec3(x=0,y=0,z=0){ return new Float32Array([x,y,z]); }
function add3(a,b){ return new Float32Array([a[0]+b[0], a[1]+b[1], a[2]+b[2]]); }
function sub3(a,b){ return new Float32Array([a[0]-b[0], a[1]-b[1], a[2]-b[2]]); }
function scale3(a,s){ return new Float32Array([a[0]*s, a[1]*s, a[2]*s]); }
function dot3(a,b){ return a[0]*b[0]+a[1]*b[1]+a[2]*b[2]; }
function cross3(a,b){ return new Float32Array([a[1]*b[2]-a[2]*b[1], a[2]*b[0]-a[0]*b[2], a[0]*b[1]-a[1]*b[0]]); }
function len3(a){ return Math.hypot(a[0],a[1],a[2]); }
function norm3(a){ const l=len3(a)||1; return new Float32Array([a[0]/l,a[1]/l,a[2]/l]); }

function quatIdentity(){ return new Float32Array([0,0,0,1]); }
function quatMul(a,b){
  const ax=a[0], ay=a[1], az=a[2], aw=a[3];
  const bx=b[0], by=b[1], bz=b[2], bw=b[3];
  return new Float32Array([
    aw*bx + ax*bw + ay*bz - az*by,
    aw*by - ax*bz + ay*bw + az*bx,
    aw*bz + ax*by - ay*bx + az*bw,
    aw*bw - ax*bx - ay*by - az*bz,
  ]);
}
function quatFromAxisAngle(axis, angle){
  const s = Math.sin(angle/2);
  return new Float32Array([axis[0]*s, axis[1]*s, axis[2]*s, Math.cos(angle/2)]);
}
function quatRotateVec3(q, v){
  // v' = q * (v,0) * conj(q)
  const x=v[0], y=v[1], z=v[2];
  const qx=q[0], qy=q[1], qz=q[2], qw=q[3];
  // calculate quat * vec
  const ix = qw*x + qy*z - qz*y;
  const iy = qw*y + qz*x - qx*z;
  const iz = qw*z + qx*y - qy*x;
  const iw = -qx*x - qy*y - qz*z;
  // result * conj(q)
  return new Float32Array([
    ix*qw + iw*(-qx) + iy*(-qz) - iz*(-qy),
    iy*qw + iw*(-qy) + iz*(-qx) - ix*(-qz),
    iz*qw + iw*(-qz) + ix*(-qy) - iy*(-qx),
  ]);
}

function quatFromMat3(m){
  // m in column-major 3x3 (as 9-length array): [m00,m10,m20, m01,m11,m21, m02,m12,m22]
  const m00=m[0], m01=m[3], m02=m[6];
  const m10=m[1], m11=m[4], m12=m[7];
  const m20=m[2], m21=m[5], m22=m[8];
  const t = m00 + m11 + m22;
  let x,y,z,w;
  if (t > 0) {
    const s = Math.sqrt(t + 1.0) * 2; // s=4*w
    w = 0.25 * s;
    x = (m21 - m12) / s;
    y = (m02 - m20) / s;
    z = (m10 - m01) / s;
  } else if ((m00 > m11) && (m00 > m22)) {
    const s = Math.sqrt(1.0 + m00 - m11 - m22) * 2; // s=4*x
    w = (m21 - m12) / s;
    x = 0.25 * s;
    y = (m01 + m10) / s;
    z = (m02 + m20) / s;
  } else if (m11 > m22) {
    const s = Math.sqrt(1.0 + m11 - m00 - m22) * 2; // s=4*y
    w = (m02 - m20) / s;
    x = (m01 + m10) / s;
    y = 0.25 * s;
    z = (m12 + m21) / s;
  } else {
    const s = Math.sqrt(1.0 + m22 - m00 - m11) * 2; // s=4*z
    w = (m10 - m01) / s;
    x = (m02 + m20) / s;
    y = (m12 + m21) / s;
    z = 0.25 * s;
  }
  return new Float32Array([x,y,z,w]);
}

function quatFromBasis(right, up, forward){
  // columns are basis vectors in world space
  const m = new Float32Array([
    right[0], right[1], right[2],
    up[0],    up[1],    up[2],
    forward[0],forward[1],forward[2],
  ]);
  return quatFromMat3(m);
}

function mat4Identity(){
  const m = new Float32Array(16);
  m[0]=1; m[5]=1; m[10]=1; m[15]=1; return m;
}
function mat4Translate(x,y,z){
  const m = mat4Identity();
  m[12]=x; m[13]=y; m[14]=z;
  return m;
}
function mat4Perspective(fovy, aspect, near, far){
  const f = 1/Math.tan(fovy/2);
  const m = new Float32Array(16);
  m[0]=f/aspect; m[5]=f; m[11]=-1; m[15]=0;
  if (far === Infinity) {
    m[10] = -1; m[14] = -2*near;
  } else {
    m[10]=(far+near)/(near-far); m[14]=(2*far*near)/(near-far);
  }
  return m;
}
function mat4LookAt(eye,center,up){
  const z = norm3(sub3(eye, center));
  const x = norm3(cross3(up, z));
  const y = cross3(z, x);
  const m = new Float32Array(16);
  m[0]=x[0]; m[4]=x[1]; m[8]=x[2]; m[12]= -dot3(x, eye);
  m[1]=y[0]; m[5]=y[1]; m[9]=y[2]; m[13]= -dot3(y, eye);
  m[2]=z[0]; m[6]=z[1]; m[10]=z[2]; m[14]= -dot3(z, eye);
  m[3]=0; m[7]=0; m[11]=0; m[15]=1;
  return m;
}

function compileShader(gl, type, source){
  const sh = gl.createShader(type);
  gl.shaderSource(sh, source);
  gl.compileShader(sh);
  if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) {
    const log = gl.getShaderInfoLog(sh);
    gl.deleteShader(sh);
    throw new Error('Shader compile error: ' + log);
  }
  return sh;
}
function createProgram(gl, vsSrc, fsSrc){
  const vs = compileShader(gl, gl.VERTEX_SHADER, vsSrc);
  const fs = compileShader(gl, gl.FRAGMENT_SHADER, fsSrc);
  const prog = gl.createProgram();
  gl.attachShader(prog, vs);
  gl.attachShader(prog, fs);
  gl.linkProgram(prog);
  if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) {
    throw new Error('Program link error: ' + gl.getProgramInfoLog(prog));
  }
  gl.deleteShader(vs); gl.deleteShader(fs);
  return prog;
}

const VS = `#version 300 es
precision highp float;
layout(location=0) in vec3 aPosition;
layout(location=1) in vec4 aColor;
uniform mat4 uModel, uView, uProj;
uniform float uPointSize;
uniform bool uUseVertexColor;
uniform vec4 uSolidColor;
out vec4 vColor;
void main(){
  gl_Position = uProj * uView * uModel * vec4(aPosition, 1.0);
  gl_PointSize = uPointSize;
  vColor = uUseVertexColor ? aColor : uSolidColor;
}`;

const FS = `#version 300 es
precision highp float;
in vec4 vColor;
uniform bool uRound;
out vec4 outColor;
void main(){
  if (uRound) {
    vec2 p = gl_PointCoord * 2.0 - 1.0;
    float d2 = dot(p,p);
    if (d2 > 1.0) discard;
  }
  outColor = vColor;
}`;

export class PointCloudViewer {
  constructor(canvas) {
    this.canvas = canvas;
    this.gl = canvas.getContext('webgl2', { antialias: true, alpha: false })
      || canvas.getContext('webgl', { antialias: true, alpha: false });
    if (!this.gl) throw new Error('无法创建 WebGL 上下文');
    this.isWebGL2 = (typeof WebGL2RenderingContext !== 'undefined') && (this.gl instanceof WebGL2RenderingContext);

    this.proj = mat4Identity();
    this.view = mat4Identity();
    this.model = mat4Identity();
    this.rotation = quatIdentity();
    this.up = vec3(0,1,0); // canonical up used by arcball
    this.controlMode = 'turntable'; // default to turntable
    this.upAxis = 'Z'; // default up axis Z
    this.upWorld = vec3(0,0,1); // derived from upAxis
    this.yaw = 0;   // turntable angles
    this.pitch = 0; // turntable angles
    this.eyeDir0 = vec3(0,0,1); // base forward from target to eye
    this.distance = 2;
    this.fovY = 60 * Math.PI/180;
    this.near = 0.01;
    this.far = Infinity;
    this.target = vec3(0,0,0);
    this.round = true;
    this.pointSize = 3.0;
    // Blender-like dark viewport background (#2f3136)
    this.bgColor = [47/255, 49/255, 54/255, 1.0];
    this.useVertexColor = true;
    this.solidColor = [1,1,1,1];
    this.count = 0;

    // Axes settings
    this.axesVisible = true;
    this.axesLength = 1.0;
    this.axesModel = mat4Identity();
    // World axes (origin)
    this.worldAxesVisible = true;
    this.worldAxesLength = 1.0;

    // Grid overlay (off by default; simple manual controls)
    this.gridVisible = false;
    this.gridY = 0.0;
    this.gridSize = 100.0;
    this.gridStep = 5.0;
    this.gridColor = [0.35, 0.38, 0.42, 0.25];
    this.pivotAxesDashed = true;

    this._initGL();
    this._initBuffers();
    this._initEvents();
    this._resize();
    this._tick = this._tick.bind(this);
    requestAnimationFrame(this._tick);
  }

  _initGL(){
    const gl = this.gl;
    // Pick shader variant based on context version
    const VS2 = VS;
    const FS2 = FS;
    const VS1 = `
attribute vec3 aPosition;
attribute vec4 aColor;
uniform mat4 uModel, uView, uProj;
uniform float uPointSize;
uniform bool uUseVertexColor;
uniform vec4 uSolidColor;
varying vec4 vColor;
void main(){
  gl_Position = uProj * uView * uModel * vec4(aPosition, 1.0);
  gl_PointSize = uPointSize;
  vColor = uUseVertexColor ? aColor : uSolidColor;
}`;
    const FS1 = `
precision mediump float;
varying vec4 vColor;
uniform bool uRound;
void main(){
  if (uRound) {
    vec2 p = gl_PointCoord * 2.0 - 1.0;
    float d2 = dot(p,p);
    if (d2 > 1.0) discard;
  }
  gl_FragColor = vColor;
}`;

    try {
      if (this.isWebGL2) {
        this.program = createProgram(gl, VS2, FS2);
      } else {
        this.program = createProgram(gl, VS1, FS1);
      }
    } catch (e) {
      // Re-throw with hint
      const hint = this.isWebGL2 ? '' : '（提示：您的浏览器可能不支持 WebGL2，已回退 WebGL1）';
      throw new Error('着色器创建失败 ' + hint + ': ' + e.message);
    }
    this.u = {
      uModel: gl.getUniformLocation(this.program, 'uModel'),
      uView: gl.getUniformLocation(this.program, 'uView'),
      uProj: gl.getUniformLocation(this.program, 'uProj'),
      uPointSize: gl.getUniformLocation(this.program, 'uPointSize'),
      uUseVertexColor: gl.getUniformLocation(this.program, 'uUseVertexColor'),
      uSolidColor: gl.getUniformLocation(this.program, 'uSolidColor'),
      uRound: gl.getUniformLocation(this.program, 'uRound'),
    };
    // Attribute locations (works in both GL1 and GL2)
    this.aPosition = gl.getAttribLocation(this.program, 'aPosition');
    this.aColor = gl.getAttribLocation(this.program, 'aColor');
    gl.useProgram(this.program);
    gl.enable(gl.DEPTH_TEST);
    gl.disable(gl.CULL_FACE);
    gl.clearColor(this.bgColor[0], this.bgColor[1], this.bgColor[2], this.bgColor[3]);

    // Axes program (simple colored lines without gl_PointCoord)
    const AVS2 = `#version 300 es
precision highp float;
layout(location=0) in vec3 aPosition;
layout(location=1) in vec4 aColor;
uniform mat4 uModel, uView, uProj;
out vec4 vColor;
void main(){
  gl_Position = uProj * uView * uModel * vec4(aPosition, 1.0);
  vColor = aColor;
}`;
    const AFS2 = `#version 300 es
precision highp float;
in vec4 vColor;
out vec4 outColor;
void main(){ outColor = vColor; }`;
    const AVS1 = `
attribute vec3 aPosition;
attribute vec4 aColor;
uniform mat4 uModel, uView, uProj;
varying vec4 vColor;
void main(){
  gl_Position = uProj * uView * uModel * vec4(aPosition, 1.0);
  vColor = aColor;
}`;
    const AFS1 = `
precision mediump float;
varying vec4 vColor;
void main(){ gl_FragColor = vColor; }`;
    this.axisProgram = this.isWebGL2 ? createProgram(gl, AVS2, AFS2) : createProgram(gl, AVS1, AFS1);
    this.au = {
      uModel: gl.getUniformLocation(this.axisProgram, 'uModel'),
      uView: gl.getUniformLocation(this.axisProgram, 'uView'),
      uProj: gl.getUniformLocation(this.axisProgram, 'uProj'),
    };
    this.aAxisPos = gl.getAttribLocation(this.axisProgram, 'aPosition');
    this.aAxisCol = gl.getAttribLocation(this.axisProgram, 'aColor');

    // World axes (dashed) program
    const WVS2 = `#version 300 es
precision highp float;
layout(location=0) in vec3 aPosition;
layout(location=1) in vec4 aColor;
layout(location=2) in float aT;
uniform mat4 uModel, uView, uProj;
out vec4 vColor; out float vT;
void main(){ gl_Position = uProj * uView * uModel * vec4(aPosition,1.0); vColor=aColor; vT=aT; }`;
    const WFS2 = `#version 300 es
precision highp float;
in vec4 vColor; in float vT;
uniform bool uDashed; uniform float uDashRepeat; uniform float uDashRatio;
out vec4 outColor;
void main(){ if(uDashed){ float seg = fract(vT * uDashRepeat); if(seg > uDashRatio) discard; } outColor = vColor; }`;
    const WVS1 = `
attribute vec3 aPosition; attribute vec4 aColor; attribute float aT;
uniform mat4 uModel, uView, uProj; varying vec4 vColor; varying float vT;
void main(){ gl_Position = uProj*uView*uModel*vec4(aPosition,1.0); vColor=aColor; vT=aT; }`;
    const WFS1 = `
precision mediump float; varying vec4 vColor; varying float vT;
uniform bool uDashed; uniform float uDashRepeat; uniform float uDashRatio;
void main(){ if(uDashed){ float seg = fract(vT * uDashRepeat); if(seg > uDashRatio) discard; } gl_FragColor = vColor; }`;
    this.worldAxisProgram = this.isWebGL2 ? createProgram(gl, WVS2, WFS2) : createProgram(gl, WVS1, WFS1);
    this.wu = {
      uModel: gl.getUniformLocation(this.worldAxisProgram, 'uModel'),
      uView: gl.getUniformLocation(this.worldAxisProgram, 'uView'),
      uProj: gl.getUniformLocation(this.worldAxisProgram, 'uProj'),
      uDashed: gl.getUniformLocation(this.worldAxisProgram, 'uDashed'),
      uDashRepeat: gl.getUniformLocation(this.worldAxisProgram, 'uDashRepeat'),
      uDashRatio: gl.getUniformLocation(this.worldAxisProgram, 'uDashRatio'),
    };
    this.aWorldPos = gl.getAttribLocation(this.worldAxisProgram, 'aPosition');
    this.aWorldCol = gl.getAttribLocation(this.worldAxisProgram, 'aColor');
    this.aWorldT = gl.getAttribLocation(this.worldAxisProgram, 'aT');

    // Grid program (uniform color lines)
    const GVS2 = `#version 300 es
precision highp float;
layout(location=0) in vec3 aPosition;
uniform mat4 uModel, uView, uProj;
void main(){ gl_Position = uProj * uView * uModel * vec4(aPosition, 1.0); }`;
    const GFS2 = `#version 300 es
precision highp float;
uniform vec4 uColor;
out vec4 outColor;
void main(){ outColor = uColor; }`;
    const GVS1 = `
attribute vec3 aPosition; uniform mat4 uModel, uView, uProj;
void main(){ gl_Position = uProj*uView*uModel*vec4(aPosition,1.0); }`;
    const GFS1 = `
precision mediump float; uniform vec4 uColor; void main(){ gl_FragColor = uColor; }`;
    this.gridProgram = this.isWebGL2 ? createProgram(gl, GVS2, GFS2) : createProgram(gl, GVS1, GFS1);
    this.gu = {
      uModel: gl.getUniformLocation(this.gridProgram, 'uModel'),
      uView: gl.getUniformLocation(this.gridProgram, 'uView'),
      uProj: gl.getUniformLocation(this.gridProgram, 'uProj'),
      uColor: gl.getUniformLocation(this.gridProgram, 'uColor'),
    };
    this.aGridPos = gl.getAttribLocation(this.gridProgram, 'aPosition');
  }

  _initBuffers(){
    const gl = this.gl;
    this.usingVAO = this.isWebGL2 && !!gl.createVertexArray;
    if (this.usingVAO) {
      this.vao = gl.createVertexArray();
      gl.bindVertexArray(this.vao);
    }

    this.posBuf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, this.posBuf);
    if (this.usingVAO) {
      gl.enableVertexAttribArray(this.aPosition);
      gl.vertexAttribPointer(this.aPosition, 3, gl.FLOAT, false, 0, 0);
    }

    this.colBuf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, this.colBuf);
    if (this.usingVAO) {
      gl.enableVertexAttribArray(this.aColor);
      gl.vertexAttribPointer(this.aColor, 4, gl.FLOAT, false, 0, 0);
    }

    if (this.usingVAO) gl.bindVertexArray(null);

    // Axes buffers (6 vertices for 3 lines from origin)
    this.axisVAO = null;
    if (this.usingVAO) {
      this.axisVAO = gl.createVertexArray();
      gl.bindVertexArray(this.axisVAO);
    }
    this.axisPosBuf = gl.createBuffer();
    this.axisColBuf = gl.createBuffer();
    this.axisTBuf = gl.createBuffer();
    const initPos = new Float32Array([
      0,0,0, 1,0,0,  // X
      0,0,0, 0,1,0,  // Y
      0,0,0, 0,0,1,  // Z
    ]);
    const cols = new Float32Array([
      1,0,0,1, 1,0,0,1,
      0,1,0,1, 0,1,0,1,
      0,0,1,1, 0,0,1,1,
    ]);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.axisPosBuf);
    gl.bufferData(gl.ARRAY_BUFFER, initPos, gl.DYNAMIC_DRAW);
    if (this.usingVAO) {
      gl.enableVertexAttribArray(this.aAxisPos);
      gl.vertexAttribPointer(this.aAxisPos, 3, gl.FLOAT, false, 0, 0);
    }
    gl.bindBuffer(gl.ARRAY_BUFFER, this.axisColBuf);
    gl.bufferData(gl.ARRAY_BUFFER, cols, gl.STATIC_DRAW);
    if (this.usingVAO) {
      gl.enableVertexAttribArray(this.aAxisCol);
      gl.vertexAttribPointer(this.aAxisCol, 4, gl.FLOAT, false, 0, 0);
      gl.bindVertexArray(null);
    }
    // axis t for dashed (0..1 per segment)
    const aT = new Float32Array([0,1, 0,1, 0,1]);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.axisTBuf);
    gl.bufferData(gl.ARRAY_BUFFER, aT, gl.STATIC_DRAW);

    // World axes buffers with dashed parameter t
    this.worldAxisVAO = null;
    if (this.usingVAO) { this.worldAxisVAO = gl.createVertexArray(); gl.bindVertexArray(this.worldAxisVAO); }
    this.worldAxisPosBuf = gl.createBuffer();
    this.worldAxisColBuf = gl.createBuffer();
    this.worldAxisTBuf = gl.createBuffer();
    const wInitPos = new Float32Array([
      0,0,0, 1,0,0,
      0,0,0, 0,1,0,
      0,0,0, 0,0,1,
    ]);
    const wCols = new Float32Array([
      1,0.2,0.2,1, 1,0.2,0.2,1,
      0.2,1,0.2,1, 0.2,1,0.2,1,
      0.2,0.6,1,1, 0.2,0.6,1,1,
    ]);
    const wT = new Float32Array([0,1, 0,1, 0,1]);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.worldAxisPosBuf);
    gl.bufferData(gl.ARRAY_BUFFER, wInitPos, gl.DYNAMIC_DRAW);
    if (this.usingVAO) { gl.enableVertexAttribArray(this.aWorldPos); gl.vertexAttribPointer(this.aWorldPos, 3, gl.FLOAT, false, 0, 0); }
    gl.bindBuffer(gl.ARRAY_BUFFER, this.worldAxisColBuf);
    gl.bufferData(gl.ARRAY_BUFFER, wCols, gl.STATIC_DRAW);
    if (this.usingVAO) { gl.enableVertexAttribArray(this.aWorldCol); gl.vertexAttribPointer(this.aWorldCol, 4, gl.FLOAT, false, 0, 0); }
    gl.bindBuffer(gl.ARRAY_BUFFER, this.worldAxisTBuf);
    gl.bufferData(gl.ARRAY_BUFFER, wT, gl.STATIC_DRAW);
    if (this.usingVAO) { gl.enableVertexAttribArray(this.aWorldT); gl.vertexAttribPointer(this.aWorldT, 1, gl.FLOAT, false, 0, 0); gl.bindVertexArray(null); }

    // Grid buffers (positions only; dynamic)
    this.gridVAO = null;
    if (this.usingVAO) { this.gridVAO = gl.createVertexArray(); gl.bindVertexArray(this.gridVAO); }
    this.gridPosBuf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, this.gridPosBuf);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(0), gl.DYNAMIC_DRAW);
    if (this.usingVAO) { gl.enableVertexAttribArray(this.aGridPos); gl.vertexAttribPointer(this.aGridPos, 3, gl.FLOAT, false, 0, 0); gl.bindVertexArray(null); }
  }

  setBackground(colorHex){
    // hex like #rrggbb
    const r = parseInt(colorHex.slice(1,3),16)/255;
    const g = parseInt(colorHex.slice(3,5),16)/255;
    const b = parseInt(colorHex.slice(5,7),16)/255;
    this.bgColor = [r,g,b,1];
  }

  setPointSize(size){ this.pointSize = size; }
  setPointShape(shape){ this.round = (shape !== 'square'); }
  setUseVertexColor(flag){ this.useVertexColor = !!flag; }
  setSolidColor(rgba){ this.solidColor = rgba; }

  setModelTranslation(tx, ty, tz){
    const m = mat4Identity();
    m[12] = tx; m[13] = ty; m[14] = tz;
    this.model = m;
  }

  setData(positions, colors, count){
    const gl = this.gl;
    this.count = count;
    gl.bindBuffer(gl.ARRAY_BUFFER, this.posBuf);
    gl.bufferData(gl.ARRAY_BUFFER, positions, gl.STATIC_DRAW);
    const cols = colors || new Float32Array(count*4).fill(1);
    if (!colors) {
      for (let i=0;i<count;i++){ cols[i*4]=1; cols[i*4+1]=1; cols[i*4+2]=1; cols[i*4+3]=1; }
    }
    gl.bindBuffer(gl.ARRAY_BUFFER, this.colBuf);
    gl.bufferData(gl.ARRAY_BUFFER, cols, gl.STATIC_DRAW);
  }

  fitToBounds(bounds){
    // Set distance to fit bounding sphere, do not change rotation
    const r = bounds.radius || 1;
    const margin = 1.2;
    const dist = (r * margin) / Math.sin(this.fovY/2);
    this.distance = Math.max(dist, 0.01);
  }

  setTarget(x,y,z){ this.target = new Float32Array([x,y,z]); }

  setPivotPreserveCamera(x,y,z){
    // Preserve eye and up, but change rotation/ distance/ target so that eye and up stay the same.
    const oldEyeLocal = scale3(quatRotateVec3(this.rotation, this.eyeDir0), this.distance);
    const oldEye = add3(this.target, oldEyeLocal);
    const oldUp = quatRotateVec3(this.rotation, this.up);

    const newTarget = new Float32Array([x,y,z]);
    const fwd = norm3(sub3(oldEye, newTarget)); // from target to eye
    const right = norm3(cross3(oldUp, fwd));
    const up = cross3(fwd, right);
    const rot = quatFromBasis(right, up, fwd);
    const dist = len3(sub3(oldEye, newTarget));

    this.rotation = rot;
    this.distance = Math.max(0.001, dist);
    this.target = newTarget;
  }

  getCameraState(){
    return {
      rotation: new Float32Array(this.rotation),
      distance: this.distance,
      target: new Float32Array(this.target),
    };
  }
  setCameraState(s){
    if (!s) return;
    this.rotation = new Float32Array(s.rotation);
    this.distance = s.distance;
    this.target = new Float32Array(s.target);
  }

  _updateView(){
    if (this.controlMode === 'turntable') {
      // Build frame from yaw/pitch around upWorld
      const u = this.upWorld; // constant world up
      // choose base forward perpendicular to u
      const baseFwd = (Math.abs(u[2]) < 0.9) ? new Float32Array([0,0,1]) : new Float32Array([0,1,0]);
      // remove component along u to ensure perpendicular
      const proj = dot3(baseFwd, u);
      const f0 = norm3(sub3(baseFwd, scale3(u, proj)));
      const qYaw = quatFromAxisAngle(u, this.yaw);
      const fYaw = quatRotateVec3(qYaw, f0);
      const right = norm3(cross3(fYaw, u));
      const qPitch = quatFromAxisAngle(right, this.pitch);
      const dir = quatRotateVec3(qPitch, fYaw);
      const eyeLocal = scale3(dir, this.distance);
      const eye = add3(this.target, eyeLocal);
      this.view = mat4LookAt(eye, this.target, u);
    } else {
      const eyeLocal = scale3(quatRotateVec3(this.rotation, this.eyeDir0), this.distance);
      const eye = add3(this.target, eyeLocal);
      const up = quatRotateVec3(this.rotation, this.up);
      this.view = mat4LookAt(eye, this.target, up);
    }
  }

  _resize(){
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const w = Math.floor(this.canvas.clientWidth * dpr);
    const h = Math.floor(this.canvas.clientHeight * dpr);
    if (this.canvas.width !== w || this.canvas.height !== h) {
      this.canvas.width = w; this.canvas.height = h;
    }
    const gl = this.gl;
    gl.viewport(0, 0, this.canvas.width, this.canvas.height);
    const aspect = Math.max(0.0001, this.canvas.width / Math.max(1, this.canvas.height));
    this.proj = mat4Perspective(this.fovY, aspect, this.near, this.far);
  }

  _tick(){
    this._resize();
    this._updateView();
    this._render();
    requestAnimationFrame(this._tick);
  }

  _render(){
    const gl = this.gl;
    gl.clearColor(this.bgColor[0], this.bgColor[1], this.bgColor[2], this.bgColor[3]);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    if (this.count === 0) return;

    gl.useProgram(this.program);
    if (this.usingVAO) {
      gl.bindVertexArray(this.vao);
    } else {
      // Bind and define attributes each frame for WebGL1 (no VAO)
      gl.bindBuffer(gl.ARRAY_BUFFER, this.posBuf);
      gl.enableVertexAttribArray(this.aPosition);
      gl.vertexAttribPointer(this.aPosition, 3, gl.FLOAT, false, 0, 0);
      gl.bindBuffer(gl.ARRAY_BUFFER, this.colBuf);
      gl.enableVertexAttribArray(this.aColor);
      gl.vertexAttribPointer(this.aColor, 4, gl.FLOAT, false, 0, 0);
    }
    gl.uniformMatrix4fv(this.u.uModel, false, this.model);
    gl.uniformMatrix4fv(this.u.uView, false, this.view);
    gl.uniformMatrix4fv(this.u.uProj, false, this.proj);
    gl.uniform1f(this.u.uPointSize, this.pointSize);
    gl.uniform1i(this.u.uUseVertexColor, this.useVertexColor ? 1 : 0);
    gl.uniform4f(this.u.uSolidColor, this.solidColor[0], this.solidColor[1], this.solidColor[2], this.solidColor[3]);
    gl.uniform1i(this.u.uRound, this.round ? 1 : 0);

    gl.drawArrays(gl.POINTS, 0, this.count);
    if (this.usingVAO) gl.bindVertexArray(null);

    // Grid (origin XZ plane at y=gridY)
    if (this.gridVisible) {
      const gl2 = this.gl;
      if (!this._gridGeomReady) this._updateGridGeometry();
      gl2.useProgram(this.gridProgram);
      if (this.usingVAO) {
        gl2.bindVertexArray(this.gridVAO);
      } else {
        gl2.bindBuffer(gl2.ARRAY_BUFFER, this.gridPosBuf);
        gl2.enableVertexAttribArray(this.aGridPos);
        gl2.vertexAttribPointer(this.aGridPos, 3, gl2.FLOAT, false, 0, 0);
      }
      const model = mat4Identity();
      gl2.uniformMatrix4fv(this.gu.uModel, false, model);
      gl2.uniformMatrix4fv(this.gu.uView, false, this.view);
      gl2.uniformMatrix4fv(this.gu.uProj, false, this.proj);
      gl2.uniform4f(this.gu.uColor, this.gridColor[0], this.gridColor[1], this.gridColor[2], this.gridColor[3]);
      gl2.drawArrays(gl2.LINES, 0, this._gridVertexCount);
      if (this.usingVAO) gl2.bindVertexArray(null);
    }

    // Draw rotation (pivot) axes at target — dashed
    if (this.axesVisible) {
      const gl2 = this.gl;
      const L = this.axesLength;
      const pos = new Float32Array([
        0,0,0,  L,0,0,
        0,0,0,  0,L,0,
        0,0,0,  0,0,L,
      ]);
      gl2.bindBuffer(gl2.ARRAY_BUFFER, this.axisPosBuf);
      gl2.bufferSubData(gl2.ARRAY_BUFFER, 0, pos);

      this.axesModel = mat4Translate(this.target[0], this.target[1], this.target[2]);

      // Use worldAxisProgram to support dashed rendering
      gl2.useProgram(this.worldAxisProgram);
      // Bind attributes manually (works both with and without VAO)
      gl2.bindBuffer(gl2.ARRAY_BUFFER, this.axisPosBuf);
      gl2.enableVertexAttribArray(this.aWorldPos);
      gl2.vertexAttribPointer(this.aWorldPos, 3, gl2.FLOAT, false, 0, 0);
      gl2.bindBuffer(gl2.ARRAY_BUFFER, this.axisColBuf);
      gl2.enableVertexAttribArray(this.aWorldCol);
      gl2.vertexAttribPointer(this.aWorldCol, 4, gl2.FLOAT, false, 0, 0);
      gl2.bindBuffer(gl2.ARRAY_BUFFER, this.axisTBuf);
      gl2.enableVertexAttribArray(this.aWorldT);
      gl2.vertexAttribPointer(this.aWorldT, 1, gl2.FLOAT, false, 0, 0);

      gl2.uniformMatrix4fv(this.wu.uModel, false, this.axesModel);
      gl2.uniformMatrix4fv(this.wu.uView, false, this.view);
      gl2.uniformMatrix4fv(this.wu.uProj, false, this.proj);
      gl2.uniform1i(this.wu.uDashed, this.pivotAxesDashed ? 1 : 0);
      gl2.uniform1f(this.wu.uDashRepeat, 20.0);
      gl2.uniform1f(this.wu.uDashRatio, 0.5);
      gl2.drawArrays(gl2.LINES, 0, 6);
    }

    // World axes at origin (dashed)
    if (this.worldAxesVisible) {
      const gl2 = this.gl;
      const L = this.worldAxesLength;
      const pos = new Float32Array([
        0,0,0,  L,0,0,
        0,0,0,  0,L,0,
        0,0,0,  0,0,L,
      ]);
      gl2.bindBuffer(gl2.ARRAY_BUFFER, this.worldAxisPosBuf);
      gl2.bufferSubData(gl2.ARRAY_BUFFER, 0, pos);

      const modelI = mat4Identity();
      gl2.useProgram(this.worldAxisProgram);
      if (this.usingVAO) {
        gl2.bindVertexArray(this.worldAxisVAO);
      } else {
        gl2.bindBuffer(gl2.ARRAY_BUFFER, this.worldAxisPosBuf);
        gl2.enableVertexAttribArray(this.aWorldPos);
        gl2.vertexAttribPointer(this.aWorldPos, 3, gl2.FLOAT, false, 0, 0);
        gl2.bindBuffer(gl2.ARRAY_BUFFER, this.worldAxisColBuf);
        gl2.enableVertexAttribArray(this.aWorldCol);
        gl2.vertexAttribPointer(this.aWorldCol, 4, gl2.FLOAT, false, 0, 0);
        gl2.bindBuffer(gl2.ARRAY_BUFFER, this.worldAxisTBuf);
        gl2.enableVertexAttribArray(this.aWorldT);
        gl2.vertexAttribPointer(this.aWorldT, 1, gl2.FLOAT, false, 0, 0);
      }
      gl2.uniformMatrix4fv(this.wu.uModel, false, modelI);
      gl2.uniformMatrix4fv(this.wu.uView, false, this.view);
      gl2.uniformMatrix4fv(this.wu.uProj, false, this.proj);
      gl2.uniform1i(this.wu.uDashed, 0);
      gl2.uniform1f(this.wu.uDashRepeat, 20.0);
      gl2.uniform1f(this.wu.uDashRatio, 0.5);
      gl2.drawArrays(gl2.LINES, 0, 6);
      if (this.usingVAO) gl2.bindVertexArray(null);
    }
  }

  _updateGridGeometry(){
    const half = Math.max(0.1, this.gridSize);
    const step = Math.max(0.01, this.gridStep);
    const y = this.gridY;
    const lines = [];
    for (let z = -half; z <= half + 1e-6; z += step) {
      lines.push(-half, y, z,  half, y, z);
    }
    for (let x = -half; x <= half + 1e-6; x += step) {
      lines.push(x, y, -half,  x, y, half);
    }
    const arr = new Float32Array(lines);
    const gl = this.gl;
    gl.bindBuffer(gl.ARRAY_BUFFER, this.gridPosBuf);
    gl.bufferData(gl.ARRAY_BUFFER, arr, gl.DYNAMIC_DRAW);
    this._gridVertexCount = arr.length / 3;
    this._gridGeomReady = true;
  }

  setGridVisible(v){ this.gridVisible = !!v; }
  setGridParams({ size, step, y, color }={}){
    if (size != null) this.gridSize = Number(size);
    if (step != null) this.gridStep = Number(step);
    if (y != null) this.gridY = Number(y);
    if (color && color.length === 4) this.gridColor = color;
    this._gridGeomReady = false;
  }

  // Interaction
  _initEvents(){
    this._onPointerDown = this._onPointerDown.bind(this);
    this._onPointerMove = this._onPointerMove.bind(this);
    this._onPointerUp = this._onPointerUp.bind(this);
    this._onWheel = this._onWheel.bind(this);
    this.canvas.addEventListener('pointerdown', this._onPointerDown);
    window.addEventListener('pointerup', this._onPointerUp);
    window.addEventListener('pointermove', this._onPointerMove);
    this.canvas.addEventListener('wheel', this._onWheel, { passive: false });
    this.canvas.addEventListener('contextmenu', e => e.preventDefault());
  }

  _pointerToNDC(evt){
    const rect = this.canvas.getBoundingClientRect();
    const x = ((evt.clientX - rect.left) / rect.width) * 2 - 1;
    const y = -(((evt.clientY - rect.top) / rect.height) * 2 - 1);
    return [x,y];
  }
  _mapToArcball(x,y){
    const r = 1.0;
    const d = x*x + y*y;
    if (d <= r*r*0.5) {
      return new Float32Array([x, y, Math.sqrt(r*r - d)]);
    } else {
      const t = r*r / (2*Math.sqrt(d));
      return norm3(new Float32Array([x*t, y*t, r*0.5]));
    }
  }

  _onPointerDown(e){
    this.canvas.setPointerCapture(e.pointerId);
    this._dragging = true;
    this._dragButton = e.button; // 0 left, 1 middle, 2 right
    this._startRot = new Float32Array(this.rotation);
    this._startNDC = this._pointerToNDC(e);
    this._startArc = this._mapToArcball(this._startNDC[0], this._startNDC[1]);
    this._lastClient = [e.clientX, e.clientY];
  }
  _onPointerMove(e){
    if (!this._dragging) return;
    if (this._dragButton === 0 && !e.shiftKey && !e.ctrlKey && !e.metaKey) {
      if (this.controlMode === 'turntable') {
        // yaw/pitch with fixed up
        const dx = e.clientX - this._lastClient[0];
        const dy = e.clientY - this._lastClient[1];
        const rotSpeed = 0.005; // radians per pixel
        this.yaw += dx * rotSpeed;
        this.pitch += dy * rotSpeed;
        const lim = Math.PI/2 - 0.01;
        this.pitch = clamp(this.pitch, -lim, lim);
      } else {
        // arcball rotate
        const ndc = this._pointerToNDC(e);
        const cur = this._mapToArcball(ndc[0], ndc[1]);
        const v0 = this._startArc; const v1 = cur;
        const axis = norm3(cross3(v0, v1));
        const dot = clamp(v0[0]*v1[0]+v0[1]*v1[1]+v0[2]*v1[2], -1, 1);
        const angle = Math.acos(dot);
        const dq = quatFromAxisAngle(axis, angle);
        this.rotation = quatMul(dq, this._startRot);
      }
    } else {
      // pan
      const dx = e.clientX - this._lastClient[0];
      const dy = e.clientY - this._lastClient[1];
      const panSpeed = (2 * this.distance * Math.tan(this.fovY/2)) / Math.max(1, this.canvas.height);
      // compute camera right and up in world
      let right, up;
      if (this.controlMode === 'turntable') {
        // reconstruct dir/right from yaw/pitch
        const u = this.upWorld;
        const baseFwd = (Math.abs(u[2]) < 0.9) ? new Float32Array([0,0,1]) : new Float32Array([0,1,0]);
        const proj = dot3(baseFwd, u);
        const f0 = norm3(sub3(baseFwd, scale3(u, proj)));
        const qYaw = quatFromAxisAngle(u, this.yaw);
        const fYaw = quatRotateVec3(qYaw, f0);
        right = norm3(cross3(fYaw, u));
        up = u;
      } else {
        right = quatRotateVec3(this.rotation, vec3(1,0,0));
        up = quatRotateVec3(this.rotation, vec3(0,1,0));
      }
      const move = add3(scale3(right, -dx * panSpeed), scale3(up, dy * panSpeed));
      this.target = add3(this.target, move);
    }
    this._lastClient = [e.clientX, e.clientY];
  }
  _onPointerUp(e){
    this._dragging = false;
    try { this.canvas.releasePointerCapture(e.pointerId); } catch {}
  }
  _onWheel(e){
    e.preventDefault();
    const scale = Math.exp(e.deltaY * 0.001);
    this.distance = clamp(this.distance * scale, 0.001, 1e6);
  }

  // Control mode and up-axis
  setControlMode(mode){
    if (mode === 'turntable' || mode === 'arcball') this.controlMode = mode;
  }
  setUpAxis(axis){
    if (axis === 'Y') {
      this.upAxis = 'Y';
      this.upWorld = vec3(0,1,0);
    } else if (axis === 'Z') {
      this.upAxis = 'Z';
      this.upWorld = vec3(0,0,1);
    }
    // Recompute yaw/pitch from current eye vector to preserve view
    const eyeLocal = sub3(this._currentEye(), this.target);
    this._syncYawPitchFromDir(eyeLocal);
  }
  _currentEye(){
    if (this.controlMode === 'turntable') {
      // rebuild from yaw/pitch
      const u = this.upWorld;
      const baseFwd = (Math.abs(u[2]) < 0.9) ? new Float32Array([0,0,1]) : new Float32Array([0,1,0]);
      const proj = dot3(baseFwd, u);
      const f0 = norm3(sub3(baseFwd, scale3(u, proj)));
      const qYaw = quatFromAxisAngle(u, this.yaw);
      const fYaw = quatRotateVec3(qYaw, f0);
      const right = norm3(cross3(fYaw, u));
      const qPitch = quatFromAxisAngle(right, this.pitch);
      const dir = quatRotateVec3(qPitch, fYaw);
      return add3(this.target, scale3(dir, this.distance));
    } else {
      const eyeLocal = scale3(quatRotateVec3(this.rotation, this.eyeDir0), this.distance);
      return add3(this.target, eyeLocal);
    }
  }
  _syncYawPitchFromDir(dir){
    // Given current target->eye vector in world, compute yaw/pitch relative to upWorld
    const u = this.upWorld;
    const d = norm3(dir);
    // project onto plane perpendicular to up for yaw
    const proj = sub3(d, scale3(u, dot3(d, u)));
    const pLen = len3(proj);
    if (pLen < 1e-6) { this.pitch = (dot3(d,u) > 0 ? Math.PI/2 - 1e-3 : -Math.PI/2 + 1e-3); return; }
    const baseFwd = (Math.abs(u[2]) < 0.9) ? new Float32Array([0,0,1]) : new Float32Array([0,1,0]);
    const baseProj = norm3(sub3(baseFwd, scale3(u, dot3(baseFwd,u))));
    // yaw is angle from baseProj to proj around u
    const a = norm3(baseProj);
    const b = norm3(proj);
    const sinYaw = dot3(u, cross3(a,b));
    const cosYaw = clamp(dot3(a,b), -1, 1);
    this.yaw = Math.atan2(sinYaw, cosYaw);
    // pitch is elevation: angle between proj and d around right axis
    this.pitch = Math.asin(clamp(dot3(d, u), -1, 1));
  }

  setAxesVisible(v){ this.axesVisible = !!v; }
  setAxesLength(L){ this.axesLength = Math.max(1e-6, Number(L)||1); }
  setAxesLengthFromRadius(r){
    const Lw = Math.max(1e-6, (r||1) * 0.4);   // world axes length
    const Lp = Math.max(1e-6, (r||1) * 0.25);  // pivot/rotation axes shorter
    this.worldAxesLength = Lw;
    this.axesLength = Lp;
  }
  setWorldAxesVisible(v){ this.worldAxesVisible = !!v; }
  setWorldAxesLength(L){ this.worldAxesLength = Math.max(1e-6, Number(L)||1); }
  setPivotAxesVisible(v){ this.axesVisible = !!v; }
  setPivotAxesDashed(v){ this.pivotAxesDashed = !!v; }
}
