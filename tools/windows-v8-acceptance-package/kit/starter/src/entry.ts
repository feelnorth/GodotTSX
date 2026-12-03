import "./bootstrap";
import { Player } from "./Player";

// 使用既有脚本槽的类注册入口；业务代码在Player.ts。
(globalThis as unknown as { Player: typeof Player }).Player = Player;
