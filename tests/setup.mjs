// Tests must explicitly supply their provider response. An overlooked mock must
// fail locally rather than sending prompts to a real service.
globalThis.fetch = async () => { throw new Error('Network is disabled in unit tests. Supply a mock.'); };
