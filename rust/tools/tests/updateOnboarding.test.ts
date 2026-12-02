import assert from 'node:assert/strict';
import { shouldReplayIntroAfterUpdate } from '../../src/shared/updateOnboarding';

assert.equal(shouldReplayIntroAfterUpdate(null, '0.5.7'), false);
assert.equal(shouldReplayIntroAfterUpdate('0.5.7', '0.5.7'), false);
assert.equal(shouldReplayIntroAfterUpdate('0.5.6', '0.5.7'), true);

console.log('ok - the intro replays for returning users after an update, not on first install');
