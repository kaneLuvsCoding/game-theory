import Fastify from 'fastify'
import { Server } from 'socket.io'
import dotenv from 'dotenv'

dotenv.config()

const fastify = Fastify({ logger: true })

const io = new Server(fastify.server, {
  cors: { origin: '*', methods: ['GET', 'POST'] }
})

// Active Rooms
// rooms[roomId] = { state: { ... }, intervalId: null }
const rooms = {};

const PHASE_DURATIONS = {
  role_reveal: 5,
  shuffle: 5,
  duel: 10,
  report: 5,
  game_over: 20
}

function createGameState() {
  return {
    players: [], // { id, name, connected, isBot, isReady, isHost }
    secretData: {}, // { [id]: { health: 'human'|'zombie'|'eliminated', subRole, inventory } }
    currentPhase: 'lobby',
    roundNumber: 0,
    maxRounds: 5,
    timer: 0,
    pairings: [],
    actions: {},
    reports: [],
    winner: null
  };
}

function shuffle(array) {
  let currentIndex = array.length, randomIndex;
  while (currentIndex > 0) {
    randomIndex = Math.floor(Math.random() * currentIndex);
    currentIndex--;
    [array[currentIndex], array[randomIndex]] = [array[randomIndex], array[currentIndex]];
  }
  return array;
}

function assignRoles(roomId) {
  const state = rooms[roomId].state;
  const aliveIds = state.players.map(p => p.id);
  shuffle(aliveIds);
  
  aliveIds.forEach((id, index) => {
    let health = 'human';
    let subRole = 'human';
    let inventory = { zombie: 0, shotgun: 0, vaccine: 0, kevlar: 0 };
    
    // 8 Players: 2 Zombies, 1 Sheriff, 1 Medic, 1 Civilian, 3 Normal Humans
    if (index < 2) {
      health = 'zombie';
      subRole = 'patient_zero';
      inventory.zombie = 1;
    } else if (index === 2) {
      subRole = 'sheriff';
      inventory.shotgun = 2;
    } else if (index === 3) {
      subRole = 'medic';
      inventory.vaccine = 1;
    } else if (index === 4) {
      subRole = 'civilian';
      inventory.shotgun = 1;
      inventory.kevlar = 1;
    } else {
      subRole = 'human';
      inventory.shotgun = 1;
    }
    
    state.secretData[id] = { health, subRole, inventory };
  });
}

function generatePairings(roomId) {
  const state = rooms[roomId].state;
  const aliveIds = state.players.filter(p => state.secretData[p.id].health !== 'eliminated').map(p => p.id);
  shuffle(aliveIds);
  
  state.pairings = [];
  for (let i = 0; i < aliveIds.length; i += 2) {
    if (i + 1 < aliveIds.length) {
      state.pairings.push({ p1: aliveIds[i], p2: aliveIds[i + 1] });
    } else {
      state.pairings.push({ p1: aliveIds[i], p2: null });
    }
  }
}

function resolveActions(roomId) {
  const state = rooms[roomId].state;
  state.pairings.forEach(pair => {
    if (!pair.p2) return; 
    
    const p1 = pair.p1;
    const p2 = pair.p2;
    const a1 = state.actions[p1] || 'none';
    const a2 = state.actions[p2] || 'none';
    
    let p1Data = state.secretData[p1];
    let p2Data = state.secretData[p2];

    if (a1 === 'shotgun') p1Data.inventory.shotgun = Math.max(0, p1Data.inventory.shotgun - 1);
    if (a1 === 'vaccine') p1Data.inventory.vaccine = Math.max(0, p1Data.inventory.vaccine - 1);
    if (a1 === 'kevlar') p1Data.inventory.kevlar = Math.max(0, p1Data.inventory.kevlar - 1);
    if (a2 === 'shotgun') p2Data.inventory.shotgun = Math.max(0, p2Data.inventory.shotgun - 1);
    if (a2 === 'vaccine') p2Data.inventory.vaccine = Math.max(0, p2Data.inventory.vaccine - 1);
    if (a2 === 'kevlar') p2Data.inventory.kevlar = Math.max(0, p2Data.inventory.kevlar - 1);

    let p1KilledByShotgun = false;
    let p2KilledByShotgun = false;

    if (a1 === 'shotgun' && a2 !== 'kevlar') p2KilledByShotgun = true;
    if (a2 === 'shotgun' && a1 !== 'kevlar') p1KilledByShotgun = true;

    let p1Cured = false;
    let p2Cured = false;
    if (a1 === 'vaccine' && p2Data.health === 'zombie') p2Cured = true;
    if (a2 === 'vaccine' && p1Data.health === 'zombie') p1Cured = true;

    let p1Infected = false;
    let p2Infected = false;
    if (a1 === 'zombie' && p1Data.health === 'zombie' && a2 !== 'kevlar' && a2 !== 'shotgun') p2Infected = true;
    if (a2 === 'zombie' && p2Data.health === 'zombie' && a1 !== 'kevlar' && a1 !== 'shotgun') p1Infected = true;

    if (p1KilledByShotgun) p1Data.health = 'eliminated';
    if (p2KilledByShotgun) p2Data.health = 'eliminated';

    // Role Swap (Vaccine vs Infect)
    if (p1Data.health !== 'eliminated' && p2Data.health !== 'eliminated') {
      if (a1 === 'vaccine' && a2 === 'zombie') {
         const tempSubRole = p1Data.subRole;
         p1Data.subRole = p2Data.subRole;
         p2Data.subRole = tempSubRole;
         const tempInv = { ...p1Data.inventory };
         p1Data.inventory = { ...p2Data.inventory };
         p2Data.inventory = tempInv;
      } else if (a2 === 'vaccine' && a1 === 'zombie') {
         const tempSubRole = p1Data.subRole;
         p1Data.subRole = p2Data.subRole;
         p2Data.subRole = tempSubRole;
         const tempInv = { ...p1Data.inventory };
         p1Data.inventory = { ...p2Data.inventory };
         p2Data.inventory = tempInv;
      }
    }

    if (p1Data.health !== 'eliminated' && p1Cured) {
      p1Data.health = 'human';
      p1Data.inventory.zombie = 0; 
    }
    if (p2Data.health !== 'eliminated' && p2Cured) {
      p2Data.health = 'human';
      p2Data.inventory.zombie = 0;
    }

    if (p1Data.health !== 'eliminated' && p1Infected && !p1Cured) {
      p1Data.health = 'zombie';
      p1Data.inventory.zombie = 1; 
    }
    if (p2Data.health !== 'eliminated' && p2Infected && !p2Cured) {
      p2Data.health = 'zombie';
      p2Data.inventory.zombie = 1;
    }
  });

  let humanCount = 0;
  let zombieCount = 0;
  let eliminatedCount = 0;

  Object.values(state.secretData).forEach(data => {
    if (data.health === 'human') humanCount++;
    else if (data.health === 'zombie') zombieCount++;
    else eliminatedCount++;
  });

  state.reports.push({
    round: state.roundNumber,
    humanCount,
    zombieCount,
    eliminatedCount
  });
}

function broadcastState(roomId) {
  if (!rooms[roomId]) return;
  const state = rooms[roomId].state;

  const publicState = {
    roomId,
    players: state.players,
    currentPhase: state.currentPhase,
    roundNumber: state.roundNumber,
    maxRounds: state.maxRounds,
    reports: state.reports,
    pairings: state.pairings,
    winner: state.winner,
    aliveCount: Object.values(state.secretData).filter(d => d.health !== 'eliminated').length
  }

  io.in(roomId).fetchSockets().then(sockets => {
    sockets.forEach(socket => {
      const privateData = state.secretData[socket.id];
      if (!privateData) return;
      
      let isDueling = false;
      let opponent = null;
      let opponentName = null;
      
      const myPair = state.pairings.find(p => p.p1 === socket.id || p.p2 === socket.id);
      if (myPair) {
        isDueling = true;
        opponent = myPair.p1 === socket.id ? myPair.p2 : myPair.p1;
        if (opponent) {
          const opp = state.players.find(p => p.id === opponent);
          if (opp) opponentName = opp.name;
        } else {
          opponentName = 'No Opponent (Bye)';
        }
      }

      const lockedIn = !!state.actions[socket.id];

      let myAction = null;
      let oppAction = null;
      if (state.currentPhase === 'report' && myPair) {
        myAction = state.actions[socket.id] || 'none';
        if (opponent) {
           oppAction = state.actions[opponent] || 'none';
        }
      }

      const allSecretData = state.currentPhase === 'game_over' ? state.secretData : null;

      socket.emit('game_state_update', {
        ...publicState,
        allSecretData,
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

function processBotActions(roomId) {
  const state = rooms[roomId].state;
  if (state.currentPhase !== 'duel' || state.pairings.length === 0) return;

  const duelists = [];
  state.pairings.forEach(pair => {
    duelists.push(pair.p1);
    if (pair.p2) duelists.push(pair.p2);
  });

  state.players.filter(p => p.isBot && duelists.includes(p.id)).forEach(bot => {
    if (!state.actions[bot.id]) {
      if (Math.random() < 0.2 || state.timer <= 2) {
        const botData = state.secretData[bot.id];
        if (botData && botData.health !== 'eliminated') {
          const options = ['none'];
          if (botData.inventory.zombie > 0) options.push('zombie');
          if (botData.inventory.shotgun > 0 && botData.health !== 'zombie') options.push('shotgun');
          if (botData.inventory.vaccine > 0) options.push('vaccine');
          if (botData.inventory.kevlar > 0) options.push('kevlar');
          
          state.actions[bot.id] = options[Math.floor(Math.random() * options.length)];
        } else {
          state.actions[bot.id] = 'none'; 
        }
        broadcastState(roomId);
      }
    }
  });
}

function startRoomTimer(roomId) {
  if (!rooms[roomId] || rooms[roomId].intervalId) return;
  
  rooms[roomId].intervalId = setInterval(() => {
    const room = rooms[roomId];
    if (!room) return;
    const state = room.state;

    if (state.currentPhase === 'lobby') {
      clearInterval(room.intervalId);
      room.intervalId = null;
      return;
    }

    if (state.timer > 0) {
      state.timer -= 1;
      io.to(roomId).emit('timer_update', state.timer);

      if (state.currentPhase === 'duel') {
        processBotActions(roomId);
        
        if (state.pairings.length > 0) {
          let allLocked = true;
          state.pairings.forEach(pair => {
            const p1Locked = !!state.actions[pair.p1] || state.secretData[pair.p1].health === 'eliminated';
            if (!p1Locked) allLocked = false;
            if (pair.p2) {
              const p2Locked = !!state.actions[pair.p2] || state.secretData[pair.p2].health === 'eliminated';
              if (!p2Locked) allLocked = false;
            }
          });
          
          if (allLocked) state.timer = 0;
        } else {
          state.timer = 0;
        }
      }
    } else {
      if (state.currentPhase === 'role_reveal') {
        state.currentPhase = 'shuffle';
        state.timer = PHASE_DURATIONS.shuffle;
      } else if (state.currentPhase === 'shuffle') {
        state.currentPhase = 'duel';
        state.timer = PHASE_DURATIONS.duel;
      } else if (state.currentPhase === 'duel') {
        resolveActions(roomId);
        state.currentPhase = 'report';
        state.timer = PHASE_DURATIONS.report;
      } else if (state.currentPhase === 'report') {
        const lastReport = state.reports[state.reports.length - 1];
        const aliveCount = lastReport.humanCount + lastReport.zombieCount;
        
        if (state.roundNumber >= state.maxRounds || aliveCount < 2 || lastReport.zombieCount === 0 || lastReport.humanCount === 0) {
          state.currentPhase = 'game_over';
          state.timer = PHASE_DURATIONS.game_over;
          if (lastReport.zombieCount >= lastReport.humanCount) {
             state.winner = 'Zombies';
          } else {
             state.winner = 'Humans';
          }
        } else {
          state.roundNumber += 1;
          state.actions = {};
          state.currentPhase = 'shuffle';
          state.timer = PHASE_DURATIONS.shuffle;
          generatePairings(roomId);
        }
      } else if (state.currentPhase === 'game_over') {
        state.currentPhase = 'lobby';
        state.winner = null;
        state.reports = [];
        state.pairings = [];
        state.players.forEach(p => {
           state.secretData[p.id] = { health: 'human', subRole: 'human', inventory: { zombie: 0, shotgun: 0, vaccine: 0, kevlar: 0 } };
        });
        clearInterval(room.intervalId);
        room.intervalId = null;
      }
      broadcastState(roomId);
    }
  }, 1000);
}

function checkAutoStart(roomId) {
  const state = rooms[roomId].state;
  if (state.currentPhase === 'lobby' && state.players.length >= 8 && state.players.every(p => p.isReady)) {
    state.currentPhase = 'role_reveal';
    state.roundNumber = 1;
    state.timer = PHASE_DURATIONS.role_reveal; 
    state.actions = {};
    state.reports = [];
    state.winner = null;
    assignRoles(roomId);
    generatePairings(roomId);
    startRoomTimer(roomId);
  }
}

io.on('connection', (socket) => {
  fastify.log.info(`Client connected: ${socket.id}`);

  const getRoomId = () => {
    return Array.from(socket.rooms).find(r => r !== socket.id);
  }

  socket.on('join_game', (data) => {
    const roomId = data.roomId.toUpperCase();
    socket.join(roomId);

    if (!rooms[roomId]) {
      rooms[roomId] = { state: createGameState(), intervalId: null };
    }

    const state = rooms[roomId].state;

    if (!state.players.find(p => p.id === socket.id)) {
      const isHost = state.players.filter(p => !p.isBot).length === 0;
      state.players.push({
        id: socket.id,
        name: data.playerName || `Survivor ${state.players.length + 1}`,
        connected: true,
        isBot: false,
        isReady: false,
        isHost
      });
      state.secretData[socket.id] = { health: 'human', subRole: 'human', inventory: { zombie: 0, shotgun: 0, vaccine: 0, kevlar: 0 } };
    }
    broadcastState(roomId);
  });

  socket.on('add_bot', () => {
    const roomId = getRoomId();
    if (!roomId || !rooms[roomId]) return;
    const state = rooms[roomId].state;

    if (state.currentPhase === 'lobby') {
      const botId = `bot-${Date.now()}`;
      state.players.push({
        id: botId,
        name: `Bot ${state.players.length + 1}`,
        connected: true,
        isBot: true,
        isReady: true,
        isHost: false
      });
      state.secretData[botId] = { health: 'human', subRole: 'human', inventory: { zombie: 0, shotgun: 0, vaccine: 0, kevlar: 0 } };
      checkAutoStart(roomId);
      broadcastState(roomId);
    }
  });

  socket.on('reconnect_game', (data) => {
    if (!data || !data.roomId || !data.oldId) {
       socket.emit('reconnect_failed');
       return;
    }
    
    const roomId = data.roomId.toUpperCase();
    if (!rooms[roomId]) {
       socket.emit('reconnect_failed');
       return;
    }
    
    const state = rooms[roomId].state;
    socket.join(roomId);
    
    const player = state.players.find(p => p.id === data.oldId);
    if (player) {
      player.id = socket.id;
      player.connected = true;
      
      state.secretData[socket.id] = state.secretData[data.oldId];
      if (socket.id !== data.oldId) delete state.secretData[data.oldId];
      
      if (state.actions[data.oldId]) {
        state.actions[socket.id] = state.actions[data.oldId];
        if (socket.id !== data.oldId) delete state.actions[data.oldId];
      }
      
      state.pairings.forEach(pair => {
        if (pair.p1 === data.oldId) pair.p1 = socket.id;
        if (pair.p2 === data.oldId) pair.p2 = socket.id;
      });

      broadcastState(roomId);
    } else {
      socket.emit('reconnect_failed');
    }
  });

  socket.on('toggle_ready', () => {
    const roomId = getRoomId();
    if (!roomId || !rooms[roomId]) return;
    const state = rooms[roomId].state;

    if (state.currentPhase === 'lobby') {
      const player = state.players.find(p => p.id === socket.id);
      if (player) {
        player.isReady = !player.isReady;
        checkAutoStart(roomId);
        broadcastState(roomId);
      }
    }
  });

  socket.on('submit_action', (action) => {
    const roomId = getRoomId();
    if (!roomId || !rooms[roomId]) return;
    const state = rooms[roomId].state;

    if (state.currentPhase === 'duel' && state.secretData[socket.id]?.health !== 'eliminated') {
      const isDueling = state.pairings.some(p => p.p1 === socket.id || p.p2 === socket.id);
      if (isDueling) {
        const data = state.secretData[socket.id];
        if (action === 'shotgun' && data.health === 'zombie') return;
        if (action === 'none' || (data.inventory[action] > 0)) {
           state.actions[socket.id] = action;
           broadcastState(roomId);
        }
      }
    }
  });

  socket.on('reset_game', () => {
    const roomId = getRoomId();
    if (!roomId || !rooms[roomId]) return;
    const state = rooms[roomId].state;

    if (state.currentPhase === 'game_over') {
      state.currentPhase = 'lobby';
      state.winner = null;
      state.reports = [];
      state.pairings = [];
      
      const bots = state.players.filter(p => p.isBot);
      bots.forEach(bot => delete state.secretData[bot.id]);
      state.players = state.players.filter(p => !p.isBot);

      state.players.forEach(p => {
         state.secretData[p.id] = { health: 'human', subRole: 'human', inventory: { zombie: 0, shotgun: 0, vaccine: 0, kevlar: 0 } };
         p.isReady = false; 
      });
      broadcastState(roomId);
    }
  });

  socket.on('hard_reset', () => {
    const roomId = getRoomId();
    if (!roomId || !rooms[roomId]) return;
    const state = rooms[roomId].state;

    const me = state.players.find(p => p.id === socket.id);
    if (!me || !me.isHost) return;

    if (rooms[roomId].intervalId) {
      clearInterval(rooms[roomId].intervalId);
    }

    delete rooms[roomId];
    io.in(roomId).disconnectSockets(true);
  });

  socket.on('disconnect', () => {
    let foundRoomId = null;
    let foundPlayer = null;

    for (const [roomId, room] of Object.entries(rooms)) {
      const player = room.state.players.find(p => p.id === socket.id);
      if (player) {
        foundRoomId = roomId;
        foundPlayer = player;
        break;
      }
    }

    if (foundRoomId && foundPlayer) {
      const state = rooms[foundRoomId].state;
      foundPlayer.connected = false;
      if (state.currentPhase === 'lobby') {
         state.players = state.players.filter(p => p.id !== socket.id);
         delete state.secretData[socket.id];

         if (foundPlayer.isHost && state.players.length > 0) {
            const nextHuman = state.players.find(p => !p.isBot);
            if (nextHuman) nextHuman.isHost = true;
         }

         if (state.players.filter(p => !p.isBot).length === 0) {
            if (rooms[foundRoomId].intervalId) {
               clearInterval(rooms[foundRoomId].intervalId);
            }
            delete rooms[foundRoomId];
         } else {
            broadcastState(foundRoomId);
         }
      } else {
         broadcastState(foundRoomId);
      }
    }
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
