# 水母驾驶

从仓库根目录启动静态 HTTP 服务后打开 `/SEC_dri/`。无需构建。旧版保存在 `classic.html`，继续引用原始的 `src/` 和 `style.css`。旧版依赖的外部服务可能无法使用。

新版从天津站附近的华捷道开始。方向键或 WASD 驾驶，空格刹车，C 切换视角，拖动场景环绕观察，滚轮缩放。双击地面传送到附近公路，R 复位，M 打开地图，L 切换光照，P 或 Esc 暂停。触屏按钮可在驾驶设置里手动启用。目的地箭头显示直线方向，不提供真实导航。

## 数据与依赖

- 道路与建筑轮廓来自 [OpenFreeMap](https://openfreemap.org/) 的 [OpenMapTiles](https://openmaptiles.org/) 矢量地图，数据 © [OpenStreetMap contributors](https://www.openstreetmap.org/copyright)，遵循 [ODbL 1.0](https://opendatacommons.org/licenses/odbl/1-0/)。`tiles/` 中的九个文件为未经修改的原始地图数据，源路径为 `https://tiles.openfreemap.org/planet/20261122_124456_pt/14/{x}/{y}.pbf`，文件名对应 x-y。其余区域按需获取。地图选点使用 OpenStreetMap 标准底图，地名检索使用 Nominatim，仅在手动提交时发起请求。
- 场景为游戏化重建。道路宽度、楼高、信号灯、远景与沿路设施包含程序生成的内容。隧道简化为带青色边灯的平面路段。不同层级道路交叉处与实地可能存在偏差。
- `lib/` 包含 Three.js r160、Leaflet 1.9.4 与矢量数据解析模块，许可证见同目录。矢量模块以 esbuild 打包 @mapbox/vector-tile 2.0.4、pbf 4.0.1 和 earcut 3.0.2。
- 在 SEC_dri 下使用 Node.js 22.12 或更新版本运行 `node tests/driving.mjs`，测试无需联网。
