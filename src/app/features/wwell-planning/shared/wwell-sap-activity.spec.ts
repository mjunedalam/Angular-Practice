import { WWELL_SAP_ACTIVITY, WWELL_SAP_PROGRESS, wwellSapActivity } from './wwell-sap-progress.config';

const idle = { progress: null, isRecalling: false, isLoading: false };

describe('wwellSapActivity - what the workflow panel says while SAP is still working', () => {
  it('says nothing when nothing is running', () => {
    expect(wwellSapActivity(idle)).toBeNull();
  });

  it.each([
    [{ progress: WWELL_SAP_PROGRESS.submitting }, WWELL_SAP_ACTIVITY.submitting],
    [{ progress: WWELL_SAP_PROGRESS.updating }, WWELL_SAP_ACTIVITY.submitting],
    [{ progress: WWELL_SAP_PROGRESS.reopening, isLoading: true }, WWELL_SAP_ACTIVITY.reopening],
    [{ progress: WWELL_SAP_PROGRESS.refreshing, isLoading: true }, WWELL_SAP_ACTIVITY.reading],
    [{ isLoading: true }, WWELL_SAP_ACTIVITY.reading],
    [{ isRecalling: true }, WWELL_SAP_ACTIVITY.recalling],
    [{ isRecalling: true, isLoading: true }, WWELL_SAP_ACTIVITY.recalling],
  ])('describes %o', (state, expected) => {
    expect(wwellSapActivity({ ...idle, ...state })).toBe(expected);
  });
});
