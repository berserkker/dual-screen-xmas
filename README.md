# Merry Christmas · 3D 粒子圣诞树

一棵可以放在**一块屏**或**两块屏**上的 3D 粒子圣诞树。打开页面只需选择「左屏 / 右屏 / 全屏」，没有照片上传；进入后只保留圣诞树、左上角标题、飘雪、背景音乐和少量图标控制。宣传时可以用 `?mode=full` 跳过选择页，直接进入单屏模式。

![模式选择](docs/preview-entry.jpg)

![单屏全屏模式](docs/preview-full.jpg)

![双屏拼接模式](docs/preview-split.jpg)

![宣传定制页](docs/preview-promo.jpg)

## 功能

- **左屏 / 右屏**：两块 16:9 页面拼成 32:9 逻辑宽屏，圣诞树中心落在接缝上。
- **全屏**：单块屏幕显示完整圣诞树，也就是可以直接分享的单屏版本。
- **3D 粒子树**：约 1900 个立体装饰，金属金、圣诞红、松绿色；Three.js + Bloom 后处理。
- **左上角标题**：Merry Christmas 固定在画面左上角；双屏配对成功后只显示在整体画面的左上角（左屏），右屏不重复，避免接缝处出现两份标题。右屏单独打开时可看到标题，配对后会自动隐藏。
- **飘雪、星形树顶、金色反光、轻微自动旋转**。
- **触控 / 鼠标交互**：单指拖动旋转；双指捏合放大缩小（约 0.7×–2.2×）；桌面端可用滚轮或触控板双指缩放；点击让整棵树散开成星云，再自动聚合回圣诞树。
- **双屏同步**：树的方向、缩放、自动旋转相位、散开动画、雪花和点击事件同步。
- **宣传直达与定制**：`?mode=full` 直达单屏场景；`?club=` 添加群名/车友会名；`?sponsor=` 添加商家鸣谢，`?sponsorUrl=` 可点击跳转。
- **背景音乐**：_We Wish You a Merry Christmas_（Kevin MacLeod，CC BY 3.0）。
- 没有摄像头权限、没有照片上传、没有需要配置的外部服务；除自定义后端外不需要联网加载任何 CDN。

## 快速启动

需要 Node.js 20 或更高版本。

```bash
cd projects/dual-screen-xmas
npm start
```

打开 <http://127.0.0.1:5173>。

> 依赖已经安装好时直接 `npm start`。如果重新 `npm install` 遇到本机 npm 缓存权限错误，可以使用项目内缓存：
> `npm install --cache .npm-cache`。

希望车机/另一台设备通过局域网访问时，让电脑开发服务器监听局域网：

```bash
HOST=0.0.0.0 npm start
```

然后用 `http://<电脑的局域网 IP>:5173` 在两块屏的浏览器里打开。两台设备在同一网络时，左/右屏会通过同一 Node 服务用 WebSocket 同步；还是建议只在 P 挡驻车时测试。

## 使用方式

1. 进入页面，看到三个选择：**左屏、右屏、全屏**。
2. **全屏**：点一下会进入单屏完整树，并尝试请求浏览器全屏；背景音乐同时开始。
3. **双屏**：
   - 在左边那块屏打开页面，选择「左屏」；
   - 在右边那块屏打开页面，选择「右屏」；
   - 两页会自动连接。顶部的小屏幕指示器会显示当前是哪一侧、另一侧是否在线。
4. 交互：
   - 单指在画面上拖动：旋转整棵树；
   - 双指捏合（或桌面滚轮 / 触控板双指）：放大缩小；双屏时两边同步缩放；
   - 在画面上轻点：整棵树散开，约 3 秒后自动回到圣诞树；
   - 点击任意一页，另一页同步响应。
5. 右下角/左下角的小图标：
   - 音乐：开启 / 静音；
   - 全屏：切换浏览器全屏；
   - 四宫格：回到「左/右/全屏」选择界面。

### 音乐说明

- 背景音乐默认在**全屏**和**左屏**播放；**右屏默认静音**，避免两块屏同时出声。
- 想让右屏单独出声，点击右屏的音乐图标即可。
- 浏览器要求先有用户操作才能播放音频，所以音乐在点击模式按钮后才开始。
- 音乐是 *We Wish You a Merry Christmas* 的器乐版本，作者 Kevin MacLeod（[incompetech.com](https://incompetech.com/music/royalty-free/index.html?isrc=USUAN1100369)），按 [CC BY 3.0](https://creativecommons.org/licenses/by/3.0/) 使用；曲调本身为传统民歌 / 公有领域。来源与许可文件在 [`public/audio/CREDITS.txt`](public/audio/CREDITS.txt)。
- 页面右下角 `i` 里有完整的音乐、字体和视觉来源说明。

## 宣传直达链接与定制页

### 直达全屏

在地址后面加 `mode=full`：

```text
https://berserkker.github.io/dual-screen-xmas/?mode=full
```

页面会跳过「左屏 / 右屏 / 全屏」选择页，直接进入单屏的圣诞树场景。浏览器通常不允许无交互自动播放声音和进入全屏，所以页面会先尝试一次；如果被浏览器拦住，**第一次点树时**会继续开启音乐并请求全屏。

### 群名 / 商家鸣谢

在直达链接上继续加参数即可，默认页面不受影响：

```text
https://berserkker.github.io/dual-screen-xmas/?mode=full&club=理想i6车友会&sponsor=示例车品&sponsorUrl=https%3A%2F%2Fexample.com
```

- `club`（或 `group`）：显示在左上角 `Merry Christmas` 上方的小字，同时用于网页标题。
- `sponsor`：显示在标题下方的「鸣谢」文字；`i` 弹窗里也会出现。
- `sponsorUrl`：可选，必须是 `http://` 或 `https://` 链接；填写后商家名称可以点击跳转。
- 添加群名/鸣谢不代表移除原有音乐、字体和视觉来源署名。
- 目前定制只支持文字和链接，不支持上传商家 logo 图片。

### 生成编码后的链接

中文、空格和链接参数需要 URL 编码，直接手写容易出错。项目带了一个小脚本：

```bash
npm run promo-link -- \
  --club "理想 i6 车友会" \
  --sponsor "示例车品" \
  --sponsor-url "https://example.com" \
  --mode full
```

脚本会输出一个已经编码好的宣传链接。选项：

- `--mode full` 直达全屏；`--mode none` 保留模式选择页。
- `--base URL` 用于本地或其他域名测试，默认 `https://berserkker.github.io/dual-screen-xmas/`。
- `--group` 是 `--club` 的别名。

## 本地与 GitHub Pages 的区别

| 场景 | 全屏 | 左屏 + 右屏 |
| --- | --- | --- |
| 本地 `npm start` | 可用 | Node 服务通过 WebSocket 同步，跨设备也可用 |
| GitHub Pages（纯静态） | 可用 | 自动使用同浏览器 `BroadcastChannel`；**两个窗口必须属于同一个浏览器**，跨设备不可用 |
| 其他纯静态托管 | 可用 | 同上；如果页面被部署到自定义域名，使用 GitHub Actions 会自动写入静态标记 |

### 同步原理

- 本机 Node 服务同时提供静态文件和 `/ws` WebSocket。页面发现自己在 Node 服务上时，左/右屏连接 WebSocket：
  - 服务器维护房间、当前 YAW、缩放、点击事件；
  - 页面用 7 次 ping-pong 估算本机与服务器的时钟差；
  - 自动旋转、雪花和散开动画都以同步后的服务器时间计算；
  - 输入事件由服务器指定 80ms 后的生效时间，两侧同时应用；缩放以乘法因子发送，服务器保存绝对缩放值。
- 页面发现自己在 GitHub Pages 上时，跳过 WebSocket，使用浏览器 `BroadcastChannel`：
  - 只同步同一个浏览器进程里的左右两个页面；
  - 两页共享系统时间、当前 YAW、缩放和点击事件，不需要服务器。
- 需要强制测试某一种方式时，可以加查询参数：
  - `?sync=broadcast` 强制使用浏览器内通道；
  - `?sync=ws` 强制尝试 WebSocket（失败后仍会回退到浏览器内通道）。
- 左右屏默认共享房间 `NOEL`；需要分开测试时，可以给两个页面加同一个 `?room=XXXX`。
- 全屏模式不使用任何同步连接。

> **GitHub Pages 不能运行 `server.mjs`。** 它只能托管静态文件，因此 GitHub Pages 上的跨设备「左屏 + 右屏」同步需要另外部署一个 WebSocket 后端（例如任意能跑 Node 的服务器）。目前仓库里没有自带跨设备后端部署方案；GitHub Pages 直接分享时，全屏版和同设备双窗版可用。

## 部署到 GitHub Pages

1. 把这个项目文件夹作为 GitHub 仓库的根目录（不是放在父级仓库的子目录里），推到 `main` 分支。
2. 在仓库 **Settings → Pages → Build and deployment**，把 **Source** 选为 **GitHub Actions**。
3. 推送后，[`.github/workflows/pages.yml`](.github/workflows/pages.yml) 会自动把 `public/` 部署到 Pages。如果仓库默认分支不是 `main`，把 workflow 里的 `branches` 改成实际分支。
4. 打开 `https://<你的用户名>.github.io/<仓库名>/`。

工作流会把 `public/sync-config.js` 标记为静态同步模式。这个标记让自定义域名也能正确走同浏览器 `BroadcastChannel`，不会尝试连接不存在的 WebSocket。

如果只想把页面发到其他静态托管：
- 上传整个 `public/`；
- 把 `public/sync-config.js` 里的值改成 `true`，或在链接后加 `?sync=broadcast`。

## 代码结构

```text
public/
  index.html             唯一页面：选择模式 + 场景
  css/app.css            模式选择、图标、弹窗样式
  js/app.js              模式切换、音频、输入、生命周期
  js/scene.js            Three.js 3D 圣诞树、Bloom、雪、散开动画
  js/sync.js             WebSocket / BroadcastChannel / 本地会话
  js/constants.js        同步用常量
  audio/                 背景音乐和署名文件
  fonts/                 Cinzel 字体和 OFL 许可
  vendor/three/          本地打包的 Three.js r160 和用到的扩展
  sync-config.js         本地 / 静态部署同步标记
server.mjs               本地静态服务 + WebSocket + 服务器时钟
scripts/promo-link.mjs   宣传链接生成器
.github/workflows/pages.yml
docs/                    README 用截图
```

## 技术细节

- **单页模式**：`index.html` 只有一个页面；「左屏 / 右屏 / 全屏」在页面内切换，没有单独的舞台路由。
- **相机切分**：虚拟宽屏通过 `PerspectiveCamera.setViewOffset` 实现；左屏取 32:9 虚拟画面的左半，右屏取右半，因此树中心正好落在接缝。竖屏时会自动调整相机距离以完整显示树。
- **缩放**：缩放只改变相机与树之间的距离，保留 16:9 / 32:9 的取景关系；双屏上的缩放值通过 WebSocket 或 BroadcastChannel 同步。
- **树**：约 1900 个装饰物（红色球、金色球/方块、绿色方块），通过 `InstancedMesh` 绘制，带有金属、清漆、环境反射和 Bloom 后处理。
- **散开**：每个装饰物有独立的散开目标、随机延迟、旋转和缓动；点击事件作为共享时间戳在两屏同时生效。约 3.3 秒后动画自动复位。
- **雪**：三层由近到远的点精灵，位置由全局时间计算，因此两屏上的雪相位一致。
- **同步通道**：
  - 本地/自托管：WebSocket；
  - 静态托管：BroadcastChannel；
  - 全屏：本地 `LocalSession`，不建立网络连接。
- **Three.js 版本**：`0.160.0`，本地存放于 `public/vendor/three/`，无 CDN 依赖。

## 已知限制

- 只支持鼠标 / 触摸拖动旋转、双指捏合 / 滚轮缩放和轻点散开，**没有摄像头手势识别**，也没有照片云 / 图片上传。
- 宣传定制目前不支持上传商家 logo；只支持群名、鸣谢文字和可选的商家链接。
- 左右屏没有自动校准尺寸；两块屏幕应使用相同的 16:9 窗口/屏幕尺寸。树本身在 32:9 虚拟画布里居中。竖屏手机打开全屏模式时会自动缩小树以完整显示，但双手柄/双屏模式仍然按横屏舞台设计。
- **没有物理接缝宽度补偿**：现在按每块屏 16:9、接缝宽度为 0 处理。上车后如果两块屏之间有明显黑边，需要再加 `gap` 参数；这也是实车联调时的主要适配项。
- 还没有在 2025 款理想 i6 上实车验证。上车前需确认两块屏能同时开浏览器、中控屏可沉浸全屏、车机 WebGL 性能足够，以及两屏亮度/色温一致。
- 仅在 P 挡驻车时使用；不要在行驶中使用动态画面或播放音乐干扰驾驶。
- 背景音乐约 3.5MB，首次播放会有很短加载时间。
- 页面内的 `?room=XXXX` 同时作为本地 WebSocket 房间名和浏览器内 `BroadcastChannel` 的房间前缀；两块屏仍然要使用同一个房间名（默认 `NOEL`）。

## 来源与许可

- 视觉方向参考了 [Gemini 3 生成的手势控制 3D 粒子圣诞树](https://github.com/echoezy9527/christmas-tree-generated-by-gemini-3)（作者：国内某厂 AI 产品经理）。本实现重新编写，只保留圣诞树视觉和散开/聚合效果，没有使用其照片、图片、摄像头手势识别或原始代码。
- 背景音乐：Kevin MacLeod 的 _We Wish You a Merry Christmas_，[CC BY 3.0](https://creativecommons.org/licenses/by/3.0/)；详见 [`public/audio/CREDITS.txt`](public/audio/CREDITS.txt)。
- 字体：Cinzel，SIL Open Font License 1.1；许可文件在 [`public/fonts/Cinzel-OFL.txt`](public/fonts/Cinzel-OFL.txt)。
- 3D 引擎：[Three.js](https://threejs.org/) r160，MIT；许可文件在 [`public/vendor/three/LICENSE`](public/vendor/three/LICENSE)。
