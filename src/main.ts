import "./ui/tokens.css";
import "./ui/app.css";
import { DataRepository } from "./core/dataset";
import { createPlatformBridge } from "./platform/bridge";
import { mountApp } from "./ui/app";

const root = document.getElementById("app");
if (!root) {
  throw new Error("找不到 #app 掛載節點");
}

mountApp(root, {
  repository: new DataRepository(),
  platform: createPlatformBridge(),
});
