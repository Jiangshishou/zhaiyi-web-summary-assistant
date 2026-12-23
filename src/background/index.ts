import { handleRuntimeCommand, togglePanelFromAction } from "./commands";
import type { RuntimeRequest, RuntimeResponseMap } from "../shared/messages";

chrome.action.onClicked.addListener((tab) => {
  void togglePanelFromAction(chrome, tab).catch((e: unknown) =>
    console.warn("[YouMind] action: toggle failed", e instanceof Error ? e.message : String(e))
  );
});

chrome.runtime.onMessage.addListener((request: RuntimeRequest, sender, sendResponse) => {
  void handleRuntimeRequest(request, sender)
    .then(sendResponse)
    .catch((e: unknown) => sendResponse({ error: e instanceof Error ? e.message : String(e) }));
  return true;
});

export const handleRuntimeRequest = (request: RuntimeRequest, sender: chrome.runtime.MessageSender): Promise<RuntimeResponseMap[RuntimeRequest["type"]]> =>
  handleRuntimeCommand(request, sender, chrome);
