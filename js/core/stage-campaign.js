/** Advance to the next explicitly registered campaign stage, if any. */
export function advanceCampaign(state) {
  if (!state || !Array.isArray(state.campaignStages)
    || !Number.isInteger(state.campaignIndex) || state.campaignIndex < 0
    || state.campaignIndex + 1 >= state.campaignStages.length) return null;
  state.campaignIndex += 1;
  state.stage = state.campaignStages[state.campaignIndex];
  return state.stage;
}
