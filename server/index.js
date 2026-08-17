import Fastify from 'fastify'
import { Server } from 'socket.io'
import dotenv from 'dotenv'

dotenv.config()

const fastify = Fastify({ logger: true })

const io = new Server(fastify.server, {
  cors: { origin: '*', methods: ['GET', 'POST'] }
})

const ROOM_ID = 'zombie-lobby'

// Full Server State (Includes Hidden Data)
let gameState = {
  players: [], // { id, name, connected, isBot, isReady }
  secretData: {}, // { [id]: { health: 'human'|'zombie'|'eliminated', inventory: { zombie: 0, shotgun: 0, vaccine: 0 } } }
  currentPhase: 'lobby', // lobby, shuffle, duel, report, game_over
  roundNumber: 0,
  maxRounds: 5,
  timer: 0,
  pairings: [], // [ { p1: id, p2: id } ] only 1 pair per round
  actions: {}, // { [id]: 'zombie' | 'shotgun' | 'vaccine' | 'none' }
  reports: [], // history of counts
  winner: null // 'Zombies' | 'Humans'
}

const PHASE_DURATIONS = {
  role_reveal: 5,
  shuffle: 5,
  duel: 10,
  report: 5,
  game_over: 20
}

// Utility to shuffle an array
function shuffle(array) {
  let currentIndex = array.length, randomIndex;
  while (currentIndex > 0) {
    randomIndex = Math.floor(Math.random() * currentIndex);
    currentIndex--;
    [array[currentIndex], array[randomIndex]] = [array[randomIndex], array[currentIndex]];
  }
  return array;
}

function assignRoles() {
  const aliveIds = gameState.players.map(p => p.id);
  shuffle(aliveIds);
  
  aliveIds.forEach((id, index) => {
    let health = 'human';
    let inventory = { zombie: 0, shotgun: 1, vaccine: 0 };
    
    // 2 Zombies, 2 Vaccines, rest Normal
    if (index < 2) {
      health = 'zombie';
      inventory.zombie = 1;
    } else if (index < 4) {
      inventory.vaccine = 1;
    }
    
    gameState.secretData[id] = { health, inventory };
  });
}

function generatePairings() {
  const aliveIds = gameState.players.filter(p => gameState.secretData[p.id].health !== 'eliminated').map(p => p.id);
  shuffle(aliveIds);
  
  gameState.pairings = [];
  for (let i = 0; i < aliveIds.length; i += 2) {
    if (i + 1 < aliveIds.length) {
      gameState.pairings.push({ p1: aliveIds[i], p2: aliveIds[i + 1] });
    } else {
      gameState.pairings.push({ p1: aliveIds[i], p2: null });
    }
  }
}

function resolveActions() {
  // Process the single pair
  gameState.pairings.forEach(pair => {
    if (!pair.p2) return; 
    
    const p1 = pair.p1;
    const p2 = pair.p2;
    const a1 = gameState.actions[p1] || 'none';
    const a2 = gameState.actions[p2] || 'none';
    
    let p1Data = gameState.secretData[p1];
    let p2Data = gameState.secretData[p2];

    // Deduct consumables
    if (a1 === 'shotgun') p1Data.inventory.shotgun = Math.max(0, p1Data.inventory.shotgun - 1);
    if (a1 === 'vaccine') p1Data.inventory.vaccine = Math.max(0, p1Data.inventory.vaccine - 1);
    if (a2 === 'shotgun') p2Data.inventory.shotgun = Math.max(0, p2Data.inventory.shotgun - 1);
    if (a2 === 'vaccine') p2Data.inventory.vaccine = Math.max(0, p2Data.inventory.vaccine - 1);

    // Evaluate Shotguns first (simultaneous death checks)
    let p1KilledByShotgun = false;
    let p2KilledByShotgun = false;

    if (a1 === 'shotgun') p2KilledByShotgun = true;
    if (a2 === 'shotgun') p1KilledByShotgun = true;

    // Evaluate Vaccines
    let p1Cured = false;
    let p2Cured = false;
    if (a1 === 'vaccine' && p2Data.health === 'zombie') p2Cured = true;
    if (a2 === 'vaccine' && p1Data.health === 'zombie') p1Cured = true;

    // Evaluate Zombie Infection
    let p1Infected = false;
    let p2Infected = false;
    if (a1 === 'zombie' && p1Data.health === 'zombie') p2Infected = true;
    if (a2 === 'zombie' && p2Data.health === 'zombie') p1Infected = true;

    // Apply Results
    // Deaths
    if (p1KilledByShotgun) p1Data.health = 'eliminated';
    if (p2KilledByShotgun) p2Data.health = 'eliminated';

    // Cures
    if (p1Data.health !== 'eliminated' && p1Cured) {
      p1Data.health = 'human';
      p1Data.inventory.zombie = 0; 
    }
    if (p2Data.health !== 'eliminated' && p2Cured) {
      p2Data.health = 'human';
      p2Data.inventory.zombie = 0;
    }

    // Infections
    if (p1Data.health !== 'eliminated' && p1Infected && !p1Cured) {
      p1Data.health = 'zombie';
      p1Data.inventory.zombie = 1; 
    }
    if (p2Data.health !== 'eliminated' && p2Infected && !p2Cured) {
      p2Data.health = 'zombie';
      p2Data.inventory.zombie = 1;
    }
  });

  // Generate Report
  let humanCount = 0;
  let zombieCount = 0;
  let eliminatedCount = 0;

  Object.values(gameState.secretData).forEach(data => {
    if (data.health === 'human') humanCount++;
    else if (data.health === 'zombie') zombieCount++;
    else eliminatedCount++;
  });

  gameState.reports.push({
    round: gameState.roundNumber,
    humanCount,
    zombieCount,
    eliminatedCount
  });
}

function broadcastState() {
  const publicState = {
    players: gameState.players,
    currentPhase: gameState.currentPhase,
    roundNumber: gameState.roundNumber,
    maxRounds: gameState.maxRounds,
    reports: gameState.reports,
    pairings: gameState.pairings,
    winner: gameState.winner,
    aliveCount: Object.values(gameState.secretData).filter(d => d.health !== 'eliminated').length
  }

  io.in(ROOM_ID).fetchSockets().then(sockets => {
    sockets.forEach(socket => {
      const privateData = gameState.secretData[socket.id];
      
      let isDueling = false;
      let opponent = null;
      let opponentName = null;
      
      const myPair = gameState.pairings.find(p => p.p1 === socket.id || p.p2 === socket.id);
      if (myPair) {
        isDueling = true;
        opponent = myPair.p1 === socket.id ? myPair.p2 : myPair.p1;
        if (opponent) {
          const opp = gameState.players.find(p => p.id === opponent);
          if (opp) opponentName = opp.name;
        } else {
          opponentName = 'No Opponent (Bye)';
        }
      }

      const lockedIn = !!gameState.actions[socket.id];

      let myAction = null;
      let oppAction = null;
      if (gameState.currentPhase === 'report' && myPair) {
        myAction = gameState.actions[socket.id] || 'none';
        if (opponent) {
           oppAction = gameState.actions[opponent] || 'none';
        }
      }

      // On game over, reveal everyone's roles
      const allSecretData = gameState.currentPhase === 'game_over' ? gameState.secretData : null;

      socket.emit('game_state_update', {
        ...publicState,
        allSecretData, // Only populated during game over
        me: {
          id: socket.id,
          ...privateData,
          isDueling,
          opponent,
          opponentName,
          lockedIn,
          myAction,
          oppAction
        }
      });
    });
  });
}

function processBotActions() {
  if (gameState.currentPhase !== 'duel' || gameState.pairings.length === 0) return;

  const duelists = [];
  gameState.pairings.forEach(pair => {
    duelists.push(pair.p1);
    if (pair.p2) duelists.push(pair.p2);
  });

  gameState.players.filter(p => p.isBot && duelists.includes(p.id)).forEach(bot => {
    if (!gameState.actions[bot.id]) {
      if (Math.random() < 0.2 || gameState.timer <= 2) {
        const botData = gameState.secretData[bot.id];
        if (botData && botData.health !== 'eliminated') {
          const options = ['none'];
          if (botData.inventory.zombie > 0) options.push('zombie');
          if (botData.inventory.shotgun > 0 && botData.health !== 'zombie') options.push('shotgun');
          if (botData.inventory.vaccine > 0) options.push('vaccine');
          
          gameState.actions[bot.id] = options[Math.floor(Math.random() * options.length)];
        } else {
          gameState.actions[bot.id] = 'none'; 
        }
        broadcastState();
      }
    }
  });
}

// Game Tick
setInterval(() => {
  if (gameState.currentPhase === 'lobby') return;

  if (gameState.timer > 0) {
    gameState.timer -= 1;
    io.to(ROOM_ID).emit('timer_update', gameState.timer);

    if (gameState.currentPhase === 'duel') {
      processBotActions();
      
      if (gameState.pairings.length > 0) {
        let allLocked = true;
        gameState.pairings.forEach(pair => {
          const p1Locked = !!gameState.actions[pair.p1] || gameState.secretData[pair.p1].health === 'eliminated';
          if (!p1Locked) allLocked = false;
          if (pair.p2) {
            const p2Locked = !!gameState.actions[pair.p2] || gameState.secretData[pair.p2].health === 'eliminated';
            if (!p2Locked) allLocked = false;
          }
        });
        
        if (allLocked) {
          gameState.timer = 0;
        }
      } else {
        gameState.timer = 0;
      }
    }
  } else {
    // Transitions
    if (gameState.currentPhase === 'role_reveal') {
      gameState.currentPhase = 'shuffle';
      gameState.timer = PHASE_DURATIONS.shuffle;
    } else if (gameState.currentPhase === 'shuffle') {
      gameState.currentPhase = 'duel';
      gameState.timer = PHASE_DURATIONS.duel;
    } else if (gameState.currentPhase === 'duel') {
      resolveActions();
      gameState.currentPhase = 'report';
      gameState.timer = PHASE_DURATIONS.report;
    } else if (gameState.currentPhase === 'report') {
      const lastReport = gameState.reports[gameState.reports.length - 1];
      const aliveCount = lastReport.humanCount + lastReport.zombieCount;
      
      if (gameState.roundNumber >= gameState.maxRounds || aliveCount < 2 || lastReport.zombieCount === 0 || lastReport.humanCount === 0) {
        gameState.currentPhase = 'game_over';
        gameState.timer = PHASE_DURATIONS.game_over;
        // Determine Winner
        if (lastReport.zombieCount >= lastReport.humanCount) {
           gameState.winner = 'Zombies';
        } else {
           gameState.winner = 'Humans';
        }
      } else {
        gameState.roundNumber += 1;
        gameState.actions = {};
        gameState.currentPhase = 'shuffle';
        gameState.timer = PHASE_DURATIONS.shuffle;
        generatePairings();
      }
    } else if (gameState.currentPhase === 'game_over') {
      // Reset to lobby
      gameState.currentPhase = 'lobby';
      gameState.winner = null;
      gameState.reports = [];
      gameState.pairings = [];
      gameState.players.forEach(p => {
         gameState.secretData[p.id] = { health: 'human', inventory: { zombie: 0, shotgun: 0, vaccine: 0 } };
      });
    }
    broadcastState();
  }
}, 1000);

function checkAutoStart() {
  if (gameState.currentPhase === 'lobby' && gameState.players.length >= 8 && gameState.players.every(p => p.isReady)) {
    gameState.currentPhase = 'role_reveal';
    gameState.roundNumber = 1;
    gameState.timer = PHASE_DURATIONS.role_reveal; 
    gameState.actions = {};
    gameState.reports = [];
    gameState.winner = null;
    assignRoles();
    generatePairings();
  }
}

io.on('connection', (socket) => {
  fastify.log.info(`Client connected: ${socket.id}`);

  socket.on('join_game', (playerName) => {
    socket.join(ROOM_ID);
    if (!gameState.players.find(p => p.id === socket.id)) {
      gameState.players.push({
        id: socket.id,
        name: playerName || `Survivor ${gameState.players.length + 1}`,
        connected: true,
        isBot: false,
        isReady: false
      });
      gameState.secretData[socket.id] = { health: 'human', inventory: { zombie: 0, shotgun: 0, vaccine: 0 } };
    }
    broadcastState();
  });

  socket.on('add_bot', () => {
    if (gameState.currentPhase === 'lobby') {
      const botId = `bot-${Date.now()}`;
      gameState.players.push({
        id: botId,
        name: `Bot ${gameState.players.length + 1}`,
        connected: true,
        isBot: true,
        isReady: true
      });
      gameState.secretData[botId] = { health: 'human', inventory: { zombie: 0, shotgun: 0, vaccine: 0 } };
      checkAutoStart();
      broadcastState();
    }
  });

  socket.on('toggle_ready', () => {
    if (gameState.currentPhase === 'lobby') {
      const player = gameState.players.find(p => p.id === socket.id);
      if (player) {
        player.isReady = !player.isReady;
        checkAutoStart();
        broadcastState();
      }
    }
  });

  socket.on('submit_action', (action) => {
    if (gameState.currentPhase === 'duel' && gameState.secretData[socket.id]?.health !== 'eliminated') {
      const isDueling = gameState.pairings.some(p => p.p1 === socket.id || p.p2 === socket.id);
      if (isDueling) {
        const data = gameState.secretData[socket.id];
        if (action === 'shotgun' && data.health === 'zombie') return; // Zombies cannot use shotgun
        if (action === 'none' || (data.inventory[action] > 0)) {
           gameState.actions[socket.id] = action;
           broadcastState();
        }
      }
    }
  });

  socket.on('reset_game', () => {
    if (gameState.currentPhase === 'game_over') {
      gameState.currentPhase = 'lobby';
      gameState.winner = null;
      gameState.reports = [];
      gameState.pairings = [];
      
      // Remove all bots from the lobby
      const bots = gameState.players.filter(p => p.isBot);
      bots.forEach(bot => {
        delete gameState.secretData[bot.id];
      });
      gameState.players = gameState.players.filter(p => !p.isBot);

      gameState.players.forEach(p => {
         gameState.secretData[p.id] = { health: 'human', inventory: { zombie: 0, shotgun: 0, vaccine: 0 } };
         p.isReady = false; // Reset humans to not ready
      });
      broadcastState();
    }
  });

  socket.on('hard_reset', () => {
    gameState = {
      players: [],
      secretData: {},
      currentPhase: 'lobby',
      roundNumber: 0,
      maxRounds: 5,
      timer: 0,
      pairings: [],
      actions: {},
      reports: [],
      winner: null
    };
    io.in(ROOM_ID).disconnectSockets(true);
  });

  socket.on('disconnect', () => {
    const player = gameState.players.find(p => p.id === socket.id);
    if (player) {
      player.connected = false;
      if (gameState.currentPhase === 'lobby') {
         gameState.players = gameState.players.filter(p => p.id !== socket.id);
         delete gameState.secretData[socket.id];
      }
    }
    broadcastState();
  });
});

const start = async () => {
  try {
    await fastify.listen({ port: 3001, host: '0.0.0.0' });
  } catch (err) {
    fastify.log.error(err);
    process.exit(1);
  }
}
start();
