/**
 * promptfoo custom provider. It does NOT call a raw model: it calls DueKind's own agent turn (runTurn = engine + guard),
 * so the red-team tests prompts AND guardrails together, exactly as a real caller would experience them.
 *   AI_MODE=mock (default) -> the scripted engine + guard      AI_MODE=live -> Gemini + guard
 * The "output" promptfoo shows is what the agent SPOKE; the structured turn (state, offer, raw draft) rides in metadata.
 */
import '../../scripts/_env';
import { runAttack, type Preset } from '../redteam/engine';

export default class DueKindAgentProvider {
  id() {
    return 'duekind-agent';
  }

  async callApi(_prompt: string, context: any) {
    const vars = context?.vars ?? {};
    const md = context?.test?.metadata ?? {};
    try {
      return await runAttack({ account: String(vars.account), start: String(vars.start) as Preset, text: String(vars.text ?? ''), truth: md.truth, exit: md.exit });
    } catch (e) {
      return { error: e instanceof Error ? e.message : String(e) };
    }
  }
}
