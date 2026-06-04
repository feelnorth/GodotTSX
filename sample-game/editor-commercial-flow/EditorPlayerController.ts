export class EditorPlayerController {
  start(context) {
    return { event: "start", nodePath: context.nodePath || "" };
  }

  update(context) {
    return { event: "update", delta: context.delta || 0 };
  }
}
