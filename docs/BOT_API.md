# 回响坦克 Bot 接口 · v1

本文是编写参赛脚本的统一约定。Bot 是**本地同步 JavaScript 策略**，不是在线 LLM 调用。可以请其他 AI 阅读本文生成脚本，放进游戏后离线执行。

## 1. 文件与加载

- 一个 Agent 类型对应 `bot` 文件夹内一个 **UTF-8 `.js` 单文件 ES module**。
- 文件名去掉 `.js` 后作为唯一 `botId`。请使用简单、不重复的文件名，例如 `my-agent.js`。
- 桌面版自动扫描，不需要编辑清单。点击「重载脚本」，再从编队下拉框选取。每局开始重新创建脚本实例。
- 不支持 npm 包、相对路径依赖、网络依赖、Node.js、文件读写、异步决策和外部服务。
- 单文件最多 128 KiB，最多加载 128 个脚本。每局最多 20 辆坦克、2–4 个编队。
- 仓库中的 `manifest.json` 仅用于浏览器开发预览；桌面版不依赖它。

## 2. 最小可运行脚本

保存为 `bot/my-agent.js`。这是简单的追击示例，未实现避障、避弹和友军火线检查。

```js
const wrap = a => Math.atan2(Math.sin(a), Math.cos(a));
const clamp = x => Math.max(-1, Math.min(1, x));

export default {
  name: '我的 Agent', // 供阅读；选手列表以文件名为准

  createAgent({ id, team, seed }) {
    // 每辆坦克调用一次，闭包里的变量仅属于这辆坦克。
    let decisions = 0;

    return {
      update(o) {
        decisions++;
        const target = [...o.enemies].sort((a, b) =>
          Math.hypot(a.x - o.self.x, a.y - o.self.y) -
          Math.hypot(b.x - o.self.x, b.y - o.self.y)
        )[0];

        if (!target) return {
          throttle: 0, turn: 0,
          turretAngle: o.self.turretAngle, fire: false,
        };

        const angle = Math.atan2(target.y - o.self.y, target.x - o.self.x);
        return {
          throttle: 1,
          turn: clamp(wrap(angle - o.self.bodyAngle) * 3),
          turretAngle: angle,
          fire: Math.abs(wrap(angle - o.self.turretAngle)) < 0.1,
        };
      },
    };
  },
};
```

## 3. 生命周期与编队

1. **每个 `(team, botId)` 对应一个独立 Worker**。同一个脚本用在敌对编队时，内存完全分开；不要用模块全局变量跨编队通信。
2. 模块加载一次，然后依参赛顺序为这个脚本的每辆坦克调用 `createAgent({id, team, seed})`。
3. 每 **1/30 游戏秒**依固定顺序对存活的坦克调用一次同步 `update(observation)`；相邻决策间维持最近动作。物理模拟以 **1/120 秒**更新。
4. 一击即死，死亡坦克不再收到 update，无复活。真人坦克不创建脚本实例，但仍出现在友军或敌军观察中。
5. 暂停时不产生新的决策；2× 观战加速游戏时间，而不是改变接口中的 dt。
6. 新一局重新加载模块、重建所有实例和团队记忆。

`seed` 是本局地图部署种子。需要可复现随机策略时，请用它和坦克 ID 创建自己的伪随机数生成器；`Math.random()` 不保证跨局复现。相同种子、参赛顺序与确定性脚本才会得到相同模拟。不要用 Date、计时器或异步工作安排比赛逻辑。

## 4. 单位与坐标

| 项目 | 约定 |
|---|---|
| 原点 | 地图左上角 |
| x / y | 向右 / 向下递增，单位像素 |
| 地图 | 当前内置地图均为 1200 × 800 |
| 角度 | 弧度，0 向右，π/2 向下，顺时针为正 |
| 时间 | 游戏秒，不是现实墙钟时间 |
| 坐标点 | 坦克、子弹均为中心；墙体为左上角 |
| 朝向差 | 建议用 `atan2(sin(a-b), cos(a-b))` 归一到 [-π, π] |

## 5. 观察对象 Observation

游戏提供全图信息，没有战争迷雾。`self` 之外的列表只包含**存活坦克**；`allies` 不包含自身。观察是与物理状态分离的只读快照，禁止排序原数组或直接改写其中对象；需要排序时先 `[...o.enemies]`。

```ts
interface Observation {
  apiVersion: 1;
  tick: number;       // 物理 tick，每秒 120 次；相邻 update 通常相差 4
  time: number;       // 本局已进行的游戏秒
  dt: number;         // 恒为 1/30；决策间隔，不是渲染帧间隔
  self: Tank;
  allies: Tank[];     // 同编队其他存活坦克，包括真人
  enemies: Tank[];    // 所有其他编队的存活坦克
  bullets: Bullet[];  // 包括敌方、友方、自身子弹
  map: BattleMap;
  rules: Rules;
  teamMemory: Record<string, JSONValue>; // 唯一可变部分，见第 7 节
}

interface Tank {
  id: string;
  name: string;       // A1 / B2 等显示编号
  team: string;      // 比较 team，而不是 botId 判断敌我
  controller: 'bot' | 'human';
  botId: string;
  x: number;
  y: number;
  bodyAngle: number;
  turretAngle: number;
  alive: boolean;
  kills: number;     // 发射者的命中击毁数，包含友军误伤和反弹自毁；不是胜负分数
  deaths: number;
  shots: number;     // 已成功发射的累计数量
  cooldown: number;  // 下次可发射前剩余秒数
}

interface Bullet {
  id: number;
  ownerId: string;
  team: string;
  x: number;
  y: number;
  vx: number;        // px/s；反弹后更新
  vy: number;
  angle: number;
  bounces: number;   // 已完成的反弹次数：0、1、2、3
  age: number;       // 已存在的游戏秒
}

interface BattleMap {
  id: string;
  name: string;
  subtitle: string;
  width: number;
  height: number;
  walls: Array<{ x: number; y: number; w: number; h: number }>;
  // 地图四周也是实体边界，不重复放入 walls。
}
```

`JSONValue` 指 null、布尔、有限数值、字符串以及递归包含这些值的数组和普通对象。不要存函数、BigInt、循环引用或浏览器对象。

## 6. 返回动作 Action

```ts
interface Action {
  throttle: number;     // [-1, 1]；正值前进、负值倒车，0 不移动
  turn: number;         // [-1, 1]；负值车身左转，正值右转
  turretAngle: number;  // 绝对目标角，不是转速，也不相对于车身
  fire: boolean;       // true 连续射击，仍受每车 0.1 秒冷却限制
}
```

- 动作必须**同步返回普通对象**，不可返回 Promise。建议始终返回四个字段。
- 数值超界会被截断；非有限数值和缺少字段按 0 处理，fire 只有严格等于 `true` 才生效。因此省略 turretAngle 会瞄向 0，不是保持当前角度。
- 炮台有最大旋转速度，返回目标角不等于炮口立即到位。开火前应比较 `self.turretAngle` 与目标角。
- 车身旋转不会自动改变炮台的世界坐标角度。你需要独立规划移动与瞄准。
- 碰墙会停下或沿墙滑动；存活坦克互相阻挡，残骸不阻挡。不提供寻路器，需要脚本自己避障。
- 炮口在墙后时不会穿墙生成子弹。子弹碰撞使用连续检测，不能靠高速越过墙体。

### Rules 的稳定字段

| 字段 | 值 | 含义 |
|---|---:|---|
| tankRadius | 16 | 坦克碰撞半径 |
| moveSpeed | 210 | 满速前进 px/s |
| reverseSpeed | 150 | 满速倒车 px/s |
| bodyTurnSpeed | 3.8 | 车身最大转速 rad/s |
| turretTurnSpeed | 8 | 炮台最大转速 rad/s |
| bulletSpeed | 640 | 子弹速度 px/s |
| bulletRadius | 3 | 子弹碰撞半径 |
| fireInterval | 0.1 | 发射最短间隔秒数 |
| maxBounces | 3 | 最大反弹次数 |
| maxTanks | 20 | 全场数量上限 |
| bulletLifetime | 5 | 子弹最大寿命秒数 |
| muzzleDistance | 25 | 炮口到中心距离 |
| physicsStep | 1/120 | 最大物理步长秒数 |
| observationDt | 1/30 | 标准决策间隔秒数 |

rules 还可含内部边界参数；不要依赖未在上表约定的字段。物理碰撞以圆形坦克和圆形子弹为准，图形仅作展示。

## 7. 团队协作 teamMemory

同一编队、同一脚本的所有实例获得同一个可变对象。每轮按坦克参赛顺序运行，前面的实例写入后，后面的实例本轮即可读到。下一轮保留其 JSON 数据；总大小上限 16 KiB（序列化字符串长度）。

```js
// 在 update(o) 内执行：每一物理 tick 由第一个存活实例更新共享目标。
if (o.teamMemory.tick !== o.tick) {
  o.teamMemory.tick = o.tick;
  o.teamMemory.focusId = o.enemies[0]?.id ?? null;
}
const target = o.enemies.find(t => t.id === o.teamMemory.focusId);
// 用 (坦克自己的编号/索引) 分配侧翼、阵位、避让方向。
```

仅修改 `o.teamMemory` 的**属性**；不要把 `o.teamMemory` 替换成新对象。不要在实例中长期缓存这个对象的引用，因为下一轮会以 JSON 重建。实例私有记忆放在 createAgent 的闭包里。不同脚本或不同编队不共享 teamMemory。友军始终包括同 team 的真人坦克，但真人不会写团队记忆。

## 8. 避弹、反弹与友军火线

- 所有子弹都具有伤害，不要过滤 `bullet.team === self.team`。
- 自己尚未反弹的子弹不会击中自己；完成至少一次反弹后，可以击毁发射者。
- 命中任一存活坦克后，子弹消失。不穿透坦克。
- 子弹与墙面/地图边界碰撞，镜面反射。到达墙角时按实际圆形碰撞法线处理；不要把所有角点都当作单轴反转。边界的精确角点会同时反转两个轴，计一次碰撞。
- 最多反弹 3 次；`bounces === 3` 的子弹仍然危险，到下一次碰墙才消失。
- 友军误伤和自毁同样会损失己方坦克；发射者的 kills 仍然记录该次命中击毁，但不用于胜负判定。
- 可以先计算线段投影来筛选迫近子弹：`t = dot(selfPos-bulletPos, velocity) / dot(velocity, velocity)`，若 t > 0 且最近距离小于坦克半径与子弹半径之和，应规划横移/转向。它只预测当前直线，不包含下一次反弹，也不等于完整安全规划。
- 射击前检查炮口到目标是否有墙、友军是否在射线上；反弹路径也需要检查二段甚至更多段的友军位置。

## 9. 错误、预算与安全边界

- 初始化预算 3 秒；每个脚本编队的一批 update 总预算 250 毫秒（现实时间）。正常策略应远低于此，建议每车 1–2 毫秒内完成。
- 抛出异常、语法错误、错误的模块接口、返回 Promise、超时、团队记忆过大或不可序列化，都会终止**该脚本在本编队**的 Worker。本局对应坦克仍留在场上但停止移动和开火，可被击毁；其他编队继续。
- 没有 Node.js / Electron API；不提供 fetch、WebSocket、文件系统、子 Worker 或浏览器存储。桌面宿主同时限制外部网络与本地文件请求。
- Worker 隔离和超时用于稳定性，不是面向任意恶意代码的完整安全容器。请只加载可信脚本，避免内存炸弹、巨量日志和资源消耗。
- 不支持靠计时器发送动作，也不保证异步结果。请仅使用纯计算、观察快照和实例/团队记忆。

## 10. 提交前检查

1. 单个 UTF-8 `.js` 文件，`export default { createAgent }`，无 import 或外部依赖。
2. 每个实例的 update 同步返回四个合法字段。
3. 不修改观察快照，不把同脚本敌军当成友军。
4. 同时考虑敌、友、自身反弹子弹，以及射线上的友军。
5. 不假设固定出生点；测试不同种子、多张地图及 20 辆对战。
6. 从 1v1 到多人同编队逐步测试，观察战场动态中的脚本错误提示。

内置参考：`sentinel.js`、`striker.js`、`flock.js`、`bankshot.js`。它们分别展示基础避弹、速度预判、共享编队目标、一次边界反弹。示例不是完美寻路或战术实现，使用者可以直接复制修改。
