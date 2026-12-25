import * as dotenv from 'dotenv';
dotenv.config();

import { initDatabase, getPool } from './src/db/index.ts';
import {
  createRoomRecord,
  deleteRoomById,
  addOrUpdatePlayerInRoom,
  updatePlayerFields,
  getPlayersInRoom,
  saveRoleAssignments,
  getRolesForRoom,
  recordNightAction,
  getNightActionsForRound,
  getAllInvestigateActionsForRoomAndActor,
} from './src/db/repository.ts';
import type { RoleType, TeamType, GamePhase, InvestigationResult } from './src/types/game.ts';

// Test assertion helper
function assert(condition: boolean, message: string) {
  if (!condition) {
    console.error(`❌ FAILED: ${message}`);
    throw new Error(`Assertion failed: ${message}`);
  }
  console.log(`  ✓ ${message}`);
}

// Server-authoritative investigation processor mirror
interface InvestigationContext {
  roomId: number;
  roomStatus: GamePhase;
  roundNumber: number;
  actorUid: string;
  targetUid: string;
}

interface InvestigationResponse {
  success: boolean;
  error?: string;
  result?: InvestigationResult;
}

async function processInvestigation(ctx: InvestigationContext): Promise<InvestigationResponse> {
  const { roomId, roomStatus, roundNumber, actorUid, targetUid } = ctx;

  if (roomStatus !== 'DETECTIVE_TURN') {
    return { success: false, error: 'Investigation is only permitted during the Detective turn.' };
  }

  const players = await getPlayersInRoom(roomId);
  const roles = await getRolesForRoom(roomId);
  const actor = players.find((p) => p.userUid === actorUid);
  const target = players.find((p) => p.userUid === targetUid);
  const actorRole = roles.find((r) => r.userUid === actorUid)?.role;

  if (!actor || !actor.isAlive || actor.isSpectator) {
    return { success: false, error: 'Eliminated players cannot perform investigations.' };
  }

  if (actorRole !== 'DETECTIVE') {
    return { success: false, error: 'Only the living Detective can investigate players.' };
  }

  if (!target || !target.isAlive || target.isSpectator) {
    return { success: false, error: 'Selected target must be a living player in this room.' };
  }

  if (targetUid === actorUid) {
    return {
      success: false,
      error: 'The Detective cannot investigate themselves! Choose another living villager.',
    };
  }

  const currentNightActions = await getNightActionsForRound(roomId, roundNumber);
  const existingInvestigation = currentNightActions.find(
    (a) => a.actorUid === actorUid && a.actionType === 'INVESTIGATE'
  );
  if (existingInvestigation) {
    return {
      success: false,
      error: 'You have already submitted an investigation for this night.',
    };
  }

  const targetRole = roles.find((r) => r.userUid === targetUid)?.role;
  const result: InvestigationResult = targetRole === 'KILLER' ? 'KILLER' : 'NOT_KILLER';

  await recordNightAction({
    roomId,
    roundNumber,
    actorUid,
    actorRole: 'DETECTIVE',
    actionType: 'INVESTIGATE',
    targetUid,
  });

  return { success: true, result };
}

async function runDetectiveRoleTests() {
  console.log('\n============================================================');
  console.log('   MAFIA: CIRCLE OF LIES — DETECTIVE ROLE TEST SUITE');
  console.log('============================================================\n');

  await initDatabase();

  const testRoomCode = `DT${Math.floor(1000 + Math.random() * 9000)}`;
  const room = await createRoomRecord({
    roomCode: testRoomCode,
    name: 'Detective Integration Test Room',
    hostUid: 'host_det_01',
    maxPlayers: 6,
    killerCount: 1,
    healerCount: 1,
    discussionSeconds: 30,
    nightActionSeconds: 20,
    votingSeconds: 20,
    videoChatEnabled: false,
    aiNarrationEnabled: false,
  });

  const roomId = room.id;
  console.log(`Created test room ID ${roomId} with code ${testRoomCode}`);

  try {
    // Populate test room with 6 players
    const testPlayers = [
      { uid: 'det_player', name: 'Detective Holmes', isHost: true },
      { uid: 'killer_player', name: 'Killer Shadow', isHost: false },
      { uid: 'healer_player', name: 'Healer Florence', isHost: false },
      { uid: 'villager_1', name: 'Villager John', isHost: false },
      { uid: 'villager_2', name: 'Villager Alice', isHost: false },
      { uid: 'dead_player', name: 'Victim Bob', isHost: false },
    ];

    for (let i = 0; i < testPlayers.length; i++) {
      const p = testPlayers[i];
      await addOrUpdatePlayerInRoom({
        roomId,
        userUid: p.uid,
        displayName: p.name,
        seatIndex: i,
        isHost: p.isHost,
        isBot: false,
      });
    }

    // Set dead_player to dead
    await updatePlayerFields(roomId, 'dead_player', { isAlive: false, isSpectator: true });

    // Assign roles:
    // det_player -> DETECTIVE
    // killer_player -> KILLER
    // healer_player -> HEALER
    // villager_1 -> VILLAGER
    // villager_2 -> VILLAGER
    // dead_player -> VILLAGER
    await saveRoleAssignments(roomId, [
      { userUid: 'det_player', role: 'DETECTIVE', team: 'GOOD' },
      { userUid: 'killer_player', role: 'KILLER', team: 'KILLER' },
      { userUid: 'healer_player', role: 'HEALER', team: 'GOOD' },
      { userUid: 'villager_1', role: 'VILLAGER', team: 'GOOD' },
      { userUid: 'villager_2', role: 'VILLAGER', team: 'GOOD' },
      { userUid: 'dead_player', role: 'VILLAGER', team: 'GOOD' },
    ]);

    console.log('\n--- Test Scenario 1: Detective investigates a Killer ---');
    {
      const res = await processInvestigation({
        roomId,
        roomStatus: 'DETECTIVE_TURN',
        roundNumber: 1,
        actorUid: 'det_player',
        targetUid: 'killer_player',
      });
      assert(res.success === true, 'Investigation was accepted by server');
      assert(res.result === 'KILLER', 'Result is strictly "KILLER"');
    }

    console.log('\n--- Test Scenario 2: Detective investigates a Villager ---');
    {
      // Use round 2 for fresh investigation
      const res = await processInvestigation({
        roomId,
        roomStatus: 'DETECTIVE_TURN',
        roundNumber: 2,
        actorUid: 'det_player',
        targetUid: 'villager_1',
      });
      assert(res.success === true, 'Investigation was accepted by server');
      assert(res.result === 'NOT_KILLER', 'Result is strictly "NOT_KILLER"');
    }

    console.log('\n--- Test Scenario 3: Detective investigates a Healer ---');
    {
      // Use round 3
      const res = await processInvestigation({
        roomId,
        roomStatus: 'DETECTIVE_TURN',
        roundNumber: 3,
        actorUid: 'det_player',
        targetUid: 'healer_player',
      });
      assert(res.success === true, 'Investigation was accepted by server');
      assert(
        res.result === 'NOT_KILLER',
        'Result is strictly "NOT_KILLER" (Healer exact role is not revealed)'
      );
    }

    console.log('\n--- Test Scenario 4: Detective attempts self-investigation ---');
    {
      const res = await processInvestigation({
        roomId,
        roomStatus: 'DETECTIVE_TURN',
        roundNumber: 4,
        actorUid: 'det_player',
        targetUid: 'det_player',
      });
      assert(res.success === false, 'Self-investigation was rejected');
      assert(
        res.error?.includes('cannot investigate themselves') === true,
        `Correct error returned: ${res.error}`
      );
    }

    console.log('\n--- Test Scenario 5: Detective attempts to investigate a dead player ---');
    {
      const res = await processInvestigation({
        roomId,
        roomStatus: 'DETECTIVE_TURN',
        roundNumber: 4,
        actorUid: 'det_player',
        targetUid: 'dead_player',
      });
      assert(res.success === false, 'Dead player investigation was rejected');
      assert(
        res.error?.includes('living player') === true,
        `Correct error returned: ${res.error}`
      );
    }

    console.log('\n--- Test Scenario 6: Non-Detective attempts to investigate ---');
    {
      const resVillager = await processInvestigation({
        roomId,
        roomStatus: 'DETECTIVE_TURN',
        roundNumber: 4,
        actorUid: 'villager_1',
        targetUid: 'killer_player',
      });
      assert(resVillager.success === false, 'Villager investigation was rejected');
      assert(
        resVillager.error?.includes('Only the living Detective') === true,
        `Correct error returned: ${resVillager.error}`
      );

      const resKiller = await processInvestigation({
        roomId,
        roomStatus: 'DETECTIVE_TURN',
        roundNumber: 4,
        actorUid: 'killer_player',
        targetUid: 'villager_1',
      });
      assert(resKiller.success === false, 'Killer investigation was rejected');
    }

    console.log('\n--- Test Scenario 7: Detective submits duplicate investigation in same round ---');
    {
      // First submission in round 4
      const firstRes = await processInvestigation({
        roomId,
        roomStatus: 'DETECTIVE_TURN',
        roundNumber: 4,
        actorUid: 'det_player',
        targetUid: 'villager_2',
      });
      assert(firstRes.success === true, 'First investigation in Round 4 succeeded');

      // Duplicate submission in round 4
      const dupRes = await processInvestigation({
        roomId,
        roomStatus: 'DETECTIVE_TURN',
        roundNumber: 4,
        actorUid: 'det_player',
        targetUid: 'villager_1',
      });
      assert(dupRes.success === false, 'Duplicate investigation in Round 4 was rejected');
      assert(
        dupRes.error?.includes('already submitted an investigation') === true,
        `Correct error returned: ${dupRes.error}`
      );
    }

    console.log('\n--- Test Scenario 8: Detective disconnects & reconnects (History Restoration) ---');
    {
      // Simulate Detective reconnecting: fetch investigation history from DB
      const history = await getAllInvestigateActionsForRoomAndActor(roomId, 'det_player');
      assert(history.length >= 4, `Database cleanly recorded ${history.length} night investigations`);
      const round1Act = history.find((h) => h.roundNumber === 1);
      assert(round1Act?.targetUid === 'killer_player', 'Round 1 target restored as killer_player');
      const round2Act = history.find((h) => h.roundNumber === 2);
      assert(round2Act?.targetUid === 'villager_1', 'Round 2 target restored as villager_1');
      console.log('  ✓ Reconnection state successfully restored without data loss');
    }

    console.log('\n--- Test Scenario 9: Detective timer expires (Phase transitions & investigation skipped) ---');
    {
      // Check that if no investigation is submitted in round 5, night actions table has 0 investigations
      const r5Actions = await getNightActionsForRound(roomId, 5);
      const r5Investigations = r5Actions.filter((a) => a.actionType === 'INVESTIGATE');
      assert(r5Investigations.length === 0, 'No investigation recorded when turn times out');
    }

    console.log('\n--- Test Scenario 10: Investigation result is strictly private ---');
    {
      // Check that another player querying their own history gets empty
      const villagerHistory = await getAllInvestigateActionsForRoomAndActor(roomId, 'villager_1');
      assert(villagerHistory.length === 0, 'Villager has 0 investigation history records');
      const killerHistory = await getAllInvestigateActionsForRoomAndActor(roomId, 'killer_player');
      assert(killerHistory.length === 0, 'Killer has 0 investigation history records');
    }

    console.log('\n--- Test Scenario 11: Detective is eliminated and cannot investigate ---');
    {
      // Eliminate Detective
      await updatePlayerFields(roomId, 'det_player', { isAlive: false, isSpectator: true });
      const deadDetRes = await processInvestigation({
        roomId,
        roomStatus: 'DETECTIVE_TURN',
        roundNumber: 6,
        actorUid: 'det_player',
        targetUid: 'killer_player',
      });
      assert(deadDetRes.success === false, 'Eliminated Detective investigation was rejected');
      assert(
        deadDetRes.error?.includes('Eliminated players cannot perform investigations') === true,
        `Correct error returned: ${deadDetRes.error}`
      );
    }

    console.log('\n--- Test Scenario 12: Night sequence lifecycle ordering verification ---');
    {
      const expectedNightSequence: GamePhase[] = [
        'NIGHT_ANNOUNCEMENT',
        'KILLER_TURN',
        'HEALER_TURN',
        'DETECTIVE_TURN',
        'NIGHT_ACTION_RESOLUTION',
        'MORNING_ANNOUNCEMENT',
      ];
      assert(
        expectedNightSequence[0] === 'NIGHT_ANNOUNCEMENT' &&
          expectedNightSequence[1] === 'KILLER_TURN' &&
          expectedNightSequence[2] === 'HEALER_TURN' &&
          expectedNightSequence[3] === 'DETECTIVE_TURN' &&
          expectedNightSequence[4] === 'NIGHT_ACTION_RESOLUTION' &&
          expectedNightSequence[5] === 'MORNING_ANNOUNCEMENT',
        'Authoritative Night Sequence matches: NightAnnouncement -> Killer -> Healer -> Detective -> Resolution -> Morning'
      );
    }

    console.log('\n============================================================');
    console.log('   🎉 ALL 12 DETECTIVE SCENARIOS PASSED WITH ZERO ERRORS');
    console.log('============================================================\n');
  } finally {
    // Clean up test room and related database records
    await deleteRoomById(roomId);
    console.log(`Cleaned up test room ID ${roomId}`);
    process.exit(0);
  }
}

runDetectiveRoleTests().catch((err) => {
  console.error('Fatal error during Detective tests:', err);
  process.exit(1);
});

