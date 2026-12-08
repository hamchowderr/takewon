import type { ProcessInputStepArgs, Processor } from '@mastra/core/processors';
import { FORKED_RUN_TOOLS, PLAN_MODE_TOOLS } from './tool-categories';
import type { TurnContextSection } from './turn-context';

/**
 * Tools that wait for an answer on a screen of the app's own. In a chat app (Teams,
 * Slack, Discord, Telegram) Mastra posts nothing for them: the run just stops, and the
 * person sees no reply at all. There the agent asks in its message instead, and the
 * person's next message carries on the conversation.
 */
export const APP_ONLY_TOOLS: readonly string[] = ['ask_user', 'submit_plan'];

/** A chat-app turn: Mastra's channels put the chat app's context on the request. */
function inChatApp(requestContext: ProcessInputStepArgs['requestContext']): boolean {
  return requestContext?.get('channel') !== undefined;
}

/** Tells the agent how to ask in a chat app, where ask_user is not offered. */
export const chatAppAskingSection: TurnContextSection = ({ requestContext }) =>
  requestContext?.get('channel') !== undefined
    ? 'This conversation is in a chat app. ask_user and submit_plan are not available here: when you need something only the person can decide, ask it plainly at the end of your message (with the choices written out, if there are some) and stop. Their next message is the answer.'
    : undefined;

/**
 * # Which tools a controller run is offered
 *
 * An input processor on the chat agent. Its `processInputStep` returns `activeTools`
 * (Mastra's per-step allowlist) before every model step, for two runs the
 * AgentController leaves unrestricted:
 *
 * - **A forked subagent run.** The controller runs a forked subagent as the chat agent
 *   itself, with `requireToolApproval: false` and no allowlist, so every tool it is
 *   offered runs without an approval card. It is limited to FORKED_RUN_TOOLS: nothing
 *   that edits, runs commands, deletes or acts on a web page. Detected from the run's
 *   memory thread, which the controller creates with `metadata.forkedSubagent: true`
 *   (`cloneThreadForFork`).
 * - **A Plan mode run resumed after an approval.** The controller applies the mode's
 *   `availableTools` to a new run, but `resumeToolCall` does not pass it on, so the
 *   resumed steps were offered every tool. The mode comes from the request context's
 *   `controller.session.modeId`, which the controller also sets on a resume.
 *
 * - **A chat-app run.** APP_ONLY_TOOLS are left out (see above).
 *
 * Outside the controller (Studio, the REST/A2A/MCP routes) there is no `controller`
 * context, and it does nothing.
 */
export class ToolScopeProcessor implements Processor<'tool-scope'> {
  readonly id = 'tool-scope';
  readonly description =
    'Limits a forked subagent run to tools that need no approval, and keeps a mode allowlist on resumed runs.';

  constructor(
    /** A mode id's allowlist (the same list as the mode's `availableTools`). */
    private readonly modeTools: Record<string, readonly string[]>,
    private readonly forkedTools: readonly string[] = FORKED_RUN_TOOLS,
  ) {}

  processInputStep({ requestContext, tools, activeTools }: ProcessInputStepArgs) {
    const controller = requestContext?.get('controller') as
      | { session?: { modeId?: string } }
      | undefined;
    const chatApp = inChatApp(requestContext);
    if (!controller && !chatApp) return {};
    const memory = requestContext?.get('MastraMemory') as
      | { thread?: { metadata?: Record<string, unknown> } }
      | undefined;
    const forked = memory?.thread?.metadata?.forkedSubagent === true;
    const modeId = controller?.session?.modeId;
    const modeAllowlist = modeId ? this.modeTools[modeId] : undefined;
    if (!forked && !modeAllowlist && !chatApp) return {};

    let allowed = activeTools ?? Object.keys(tools ?? {});
    if (chatApp) allowed = allowed.filter((name) => !APP_ONLY_TOOLS.includes(name));
    if (modeAllowlist) allowed = allowed.filter((name) => modeAllowlist.includes(name));
    if (forked) allowed = allowed.filter((name) => this.forkedTools.includes(name));
    return { activeTools: allowed };
  }
}

/** The chat agent's tool scope, with Plan mode's allowlist (lib/agent-controller.ts). */
export const toolScopeProcessor = new ToolScopeProcessor({ plan: PLAN_MODE_TOOLS });
