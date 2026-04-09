import type { BridgeEvent, ChannelAdapter, ChannelKind, TypedEventBus } from "@coderelay/bridge-core";
import type { BridgeRuntime } from "@coderelay/bridge-core";

export class FeishuChannelAdapter implements ChannelAdapter {
  readonly kind: ChannelKind = "feishu";

  constructor(
    private readonly deps: {
      appId?: string;
      appSecret?: string;
      eventBus: TypedEventBus<BridgeEvent>;
      runtime: BridgeRuntime;
    }
  ) {}

  async start(): Promise<void> {
    this.deps.eventBus.subscribe((event) => {
      if (event.type === "message.agent.done" && event.channel === this.kind) {
        console.log(`[Feishu] outbound final message for ${event.sessionId}: ${event.finalText}`);
      }
    });

    const configured = this.deps.appId && this.deps.appSecret ? "credentials configured" : "credentials missing";
    console.log(`[Feishu] adapter ready (${configured})`);
  }
}
