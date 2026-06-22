import {
  Color,
  Vector2,
  createGodotApiClient,
} from "../dist/js-core/godot-api.js";
import { GodotBridgeHost } from "../dist/js-core/bridge-host.js";
import { createGodotPapiRuntime } from "../dist/js-core/godot-papi-runtime.js";
import {
  ButtonApi,
  ColorRectApi,
  GeneratedGodotApi,
  LabelApi,
} from "../dist/js-core/generated/godot.generated.js";

export async function runCommercialMiniGameSample(transport) {
  const host = new GodotBridgeHost(transport);
  const papi = createGodotPapiRuntime(createGodotApiClient(host));
  const generated = new GeneratedGodotApi(papi);

  const root = await generated.getNode("/root/Main");
  const title = await generated.createLabel();
  const startButton = await generated.createButton();
  const player = await generated.createColorRect();
  const resourceLoader = await generated.getResourceLoader();
  const input = await generated.getInput();
  const time = await generated.getTime();

  await root.callAddChild(title);
  await root.callAddChild(startButton);
  await root.callAddChild(player);

  await title.setText("JsBradge Commercial Sample");
  await startButton.setText("Start");
  await startButton.onPressed(() => {});

  await player.setPosition(Vector2(128, 192));
  await player.setColor(Color(0.3, 0.8, 0.5, 1));
  await player.setSize(Vector2(32, 32));
  await player.onGuiInput(() => {});

  const iconExists = await resourceLoader.callExists("res://icon.svg", "Texture2D");
  const texture = await generated.loadTexture2D("res://icon.svg");
  const hudScene = await generated.loadPackedScene("res://scenes/hud.tscn");
  const hud = await hudScene.callInstantiate();
  await root.callAddChild(hud);

  const pressed = await input.callIsActionPressed("ui_accept");
  const ticks = await time.callGetTicksMsec();
  const valid = await player.isValid();

  return {
    root,
    title,
    startButton,
    player,
    hud,
    texture,
    resourceLoader,
    input,
    time,
    state: {
      iconExists,
      pressed,
      ticks,
      valid,
    },
    typeChecks: {
      title: title instanceof LabelApi,
      button: startButton instanceof ButtonApi,
      player: player instanceof ColorRectApi,
    },
  };
}
