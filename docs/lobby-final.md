# 大厅专项精修交付

本次从 `8891ca529e1df8ad08441229737eedc411add082` 回退版开始。用户已确认阶段 B 组件“符合预期”，随后集成卡片、按钮、面板，完成三档双模式浏览器验收。

## 组件与根因

- 双框、上下红条和金纹来自旧生成素材，而不是运行时自动重复。现直接使用指定 ZIP 内完整无字插画，外框、纸面、描光、徽章分层；卡比约 0.8，内部插画占比74%。
- 插画 `width:100%` 叠加左右外边距导致越界；现清除旧宽度与外边距，改用同一内容窗口。
- 勾选原在插画裁切层内；现挂在卡片根层，选中不改变布局。
- 按钮保留原金属边、倒角、高光、铆钉和底部厚度，仅局部去除重复花纹。创建为金色加号，加入为金色进入箭头。
- 面板保留古金雕花与原红色绸带，纸面采用同一低对比原始纸纹块，增加文案内距。
- 运行时多片绘制在非整数舞台缩放下曾出现细缝，该方案已撤回。面板离线九宫格保角合成、按钮离线三段合成，再以整图绘制；生成脚本核对原材质重建和四角像素。
- 844×390 两侧留边来自固定舞台。只对大厅横向扩展可用画布，保留原缩放和商人/Logo尺寸；安全区按较大侧对称避让。进入房间或牌桌仍为原1080×560舞台。
- 导航顺序与业务不变；主页底板去重复纹样，调整字重，并用透明区域将修改控件的最小点击高度扩展至约44px。

## 素材来源与重建

用户提供的 `splendor_renaissance_pixel_wechat.zip` 共143张PNG。SHA-256：

`e523ed6f21f31d1eb1f9fb5b937e6052c12dcf4255253c0e762d95f4b2d27714`

源 ZIP 约2.4MB，完整移到工程外 `../splendor-assets/splendor_renaissance_pixel_wechat.zip`，避免小程序预览编译器单文件2MB限制；`.tmp/README.md` 保留位置说明。未修改压缩包字节。

工程外旧 `lobby2/` 有23张图片未随 Git 回退，因此不作为本轮构建输入。新脚本从回退版已入库运行字节恢复背景、人物、Logo等不变美术，从指定ZIP复制两张完整原画，输出至 `../splendor-assets/lobby-final/`。

```sh
/usr/bin/python3 preview/prepare-lobby-final.py
/usr/bin/python3 preview/build-lobby-inline.py
node tests/run-all.js
```

素材生成需要Pillow、上述源包及基线Git历史；正常运行使用已生成的原生内联素材和H5外链图片，不依赖源ZIP。所有最终内联WebP为无损VP8L，没有减色、降低原画分辨率或引入网络图床。

## 验证结果

- `node tests/run-all.js`：**19/19**，含规则120局、房间、主题、用户、好友、页面及H5回归。
- 主包约 **2018.1KiB / 2048KiB**；不再内联不可选皇家主题的旧缩略图和被覆盖的旧大厅SVG。原图仍保留在预览源目录。
- `git diff --check` 通过。
- 844×390、1080×560、1280×720，DPR2，标准/娱乐共六张真实运行截图。
- 卡片尺寸分别约146.35×182.93、183.28×229.09、217.22×271.52逻辑像素，卡比均约0.8，文案无溢出。
- 浏览器18项交互检查：2/3/4人数、透明扩展点击区、标准3人人机、娱乐4人人机、创建/退出本地预览房间、加入校验/无云反馈、7项导航、更多玩法不可用条目。
- 真实鼠标按压三种按钮均激活对应pressed材质，三个操作入口复核通过。
- 模拟44px双侧安全区及右上胶囊：大厅保持在x44.19…799.81，资源栏下移至y45.96；此为H5注入数据检查，不是真机证据。

开始按钮沿用原有人数确认弹层，再选择人数开局。未改变该业务流程。

## 视觉证据

本次本地证据在相邻工作区 `../tmp/lobby-final-baseline/`：

- `final-{844,1080,1280}-{standard,entertainment}.png`：六张原始DPR2截图。
- `comparison-components-actual.png`：核心组件前后真实裁切。
- `comparison-hall-844.png`：完整大厅前后对比。
- `comparison-reference-before-after.png`：指定ZIP的demo参考、修改前、集成后并排图；原始截图另存。
- `integrated-views.json`、`functional-validation.json`、`slice-interaction-validation.json`：实际尺寸及交互记录。
- `report.html`：本地可浏览总报告。

## 交付边界

- 已解决：重复装饰、双框、插画越界、勾选裁切、卡比、按钮花纹、纸面横纹/内距、横向无效留边及控件点击区。
- 无新增美术素材阻塞；背景、商人、Logo、前景、七项导航功能及模式数据沿用现有版本。
- 微信真机和真实云房间加入尚未验证。浏览器只验证了本地房间和“未连接云端”的真实反馈。
- 1280×720仍保留原舞台纵向自然留白，未为填满视口拉伸整个大厅。文字保持WXML/DOM渲染，本轮未进行全局字体或整个大厅架构重写。

## 修改入口

- `pages/index/index.js`：大厅可用横向宽度及安全区。
- `preview/wxss-src/index.wxml`、`preview/lobby-pixel.template.wxss`：已验收组件结构、材质和状态。
- `preview/prepare-lobby-final.py`、`preview/build-lobby-inline.py`：可复现素材与内联链路。
- `preview/art.js`：不再重复内联不可见旧资源。
- `preview/build.js`：H5补齐原生hover-class按压反馈。
- `tests/static.js`、`tests/page-runtime.js`、`tests/preview.js`：比例、独立徽章、安全区、牌桌宽度回归。
- `pages/index/*.generated.wxss`、`pages/index/index.wxml`、`preview/h5-assets/`、`index.html`：对应生成产物。
