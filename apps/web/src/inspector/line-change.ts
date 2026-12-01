// Changing a line the scenario made in a way that is not an edit: its name or its colour.
import { refreshScenario } from '../scenarios/scenario-client.ts';

/**
 * Sends a new name or colour for a line and reads the scenario again, since the line list, the
 * map and the line panel all show both. Gives null when it is saved, or the reason it was not, in
 * words to show: the API's own, or that the editor could not be reached.
 */
export async function changeLine(
  scenarioId: number,
  routeId: number,
  change: { name: string } | { color: string },
): Promise<string | null> {
  const what = 'name' in change ? 'name' : 'colour';
  try {
    const res = await fetch(`/api/scenarios/${scenarioId}/routes/${routeId}`, {
      method: 'PATCH',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(change),
    });
    if (!res.ok) {
      const body = (await res.json().catch(() => ({}))) as { message?: string };
      return body.message ?? `The ${what} could not be changed`;
    }
    await refreshScenario();
    return null;
  } catch {
    return `The ${what} could not be saved: the editor's server did not answer`;
  }
}
