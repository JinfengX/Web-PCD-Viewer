# Web PCD Viewer

[English](README.md) | 中文说明

一个开箱即用（无需构建）的 Web 点云查看器，支持 PLY 文件。在需要时可搭配轻量 Node.js 服务器浏览目录、列出文件并流式读取大数据集。

## 功能特性

- PLY 支持
  - 解析 ASCII 和 binary_little_endian PLY（坐标 + 可选 RGBA 颜色）
  - 加载时计算包围球与几何中心
- 渲染与交互
  - WebGL 点渲染（圆/方），点大小滑块，深色主题
  - 相机：球面（Arcball）与转台（Turntable），可设置上轴（Y/Z）
  - 旋转中心：原点 / 点云中心 / 自定义
  - 坐标系：世界坐标系（实线）与旋转坐标系（虚线）
  - 地面网格（可配置尺寸/步长/高度）
  - 切换文件时保持相机姿态与点大小
- 文件浏览
  - 本地：通过“导入”选择 `.ply` 文件或文件夹
  - 服务器：目录树 + 文件列表（根目录递归显示，子目录只显示一层）
  
- 健壮性
  - 缺失/卸载文件与网络请求超时处理，避免页面卡死
  - 服务端列目录遵从真实路径，支持符号链接目录/文件去重，阻止路径穿越

## 快速开始

本项目有两种使用方式：1）直接本地打开页面；2）用 Node 服务器浏览数据集目录。

### 1）本地（静态服务，无需 API）

现代浏览器通过 `file://` 打开页面时，通常会阻止 ES Module 脚本加载。
请先启动一个轻量的静态服务，再通过 `http://` 访问页面：

```bash
# 方案 A：Python 3
python3 -m http.server 8080
# 方案 B：Node
npx serve .
```

然后访问 http://localhost:8080/ ，点击“导入”选择 `.ply` 文件。

提示
- 不要用 `file://` 直接打开 `index.html`，模块脚本可能被浏览器拦截。
- 浏览器不会暴露导入文件的绝对路径。若需要浏览目录，请使用 Node 服务器模式。

### 2）Node 服务器（浏览数据集目录）

服务器用于托管 UI、列出 `.ply` 文件，并通过 /data 提供流式访问以便浏览大数据集。

- 依赖：Node.js 16+
- 启动服务：

```bash
# Linux/macOS
DATA_DIR=/absolute/path/to/your/ply/folder PORT=8080 node server.js

# Windows PowerShell
$env:DATA_DIR='C:\\absolute\\path\\to\\ply'; $env:PORT='8080'; node server.js
```

- 打开 http://localhost:8080/
- 左侧为目录树 + 文件列表，右侧为 WebGL 画布

安全性
- 服务端只允许访问 `DATA_DIR` 范围内路径（安全拼接 + 拒绝穿越）
 

## 界面说明

顶部工具栏
- 旋转中心：原点 / 点云中心 / 自定义
- 自适应：视图适配当前点云
- 重置：重置相机姿态与距离
- 更多设置（标签页）
  - 渲染：背景色、点形状（圆/方）、点大小、侧栏宽度
  - 相机：旋转模式（球面/转台）、上轴（Y/Z）、不要平移模型（保持原始坐标）
  - 中心：自定义旋转中心 X/Y/Z，并“设为目标点”
  - 网格：显示网格（S 半边长、d 步长、y 高度）
  - 坐标系：世界/旋转坐标系显隐、旋转坐标系样式（虚线/实线）

左侧面板
- 目录树：用于导航，仅展示目录节点
- 文件列表：展示选中目录里的 `.ply`
  - 根目录：递归显示子目录中所有 `.ply`
  - 子目录：仅显示该目录“一层”的 `.ply`

鼠标/键盘
- 左键拖动：旋转（Arcball/Turntable）
- 右键/中键拖动：平移
- 滚轮：缩放
- ←/→：切换上/下一个文件


## 项目结构

```
.
├── index.html        # UI 外壳
├── style.css         # 深色主题样式
├── src/
│   ├── main.js       # UI 逻辑：目录/文件、控件、导航
│   ├── viewer.js     # WebGL 渲染（坐标系、网格、相机、点渲染）
│   └── plyParser.js  # PLY 解析（ASCII + binary little‑endian）
└── server.js         # Node 服务（/api/list, /data, /api/reveal）
```

## 其它

- 支持现代浏览器（Chromium/Firefox/Safari）。WebGL2 可获得更佳效果（如启用 EDL）。
- 无需构建步骤：直接打开 `index.html` 即可，或运行 Node 服务器浏览数据集。

## 致谢

本项目在 AI 工具的辅助下完成。

## 许可证

本项目采用 MIT 开源许可协议。
