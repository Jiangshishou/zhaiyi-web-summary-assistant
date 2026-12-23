import type { RuntimeRequest, RuntimeResponse } from "../shared/messages";
import { isErrorResponse } from "../shared/errorResponse";

export async function sendRuntimeMessage<T extends RuntimeRequest>(request: T): Promise<RuntimeResponse<T["type"]>> {
  const response = (await chrome.runtime.sendMessage(request)) as unknown;
  if (isErrorResponse(response)) throw new Error(response.error);
  return response as RuntimeResponse<T["type"]>;
}
