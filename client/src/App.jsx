import { useState, useEffect } from 'react'
import { io } from 'socket.io-client'
import { motion, AnimatePresence } from 'framer-motion'

function App() {
  const [socket, setSocket] = useState(null)
  const [connected, setConnected] = useState(false)
  const [gameState, setGameState] = useState(null)
  const [timer, setTimer] = useState(0)
  
  const [playerName, setPlayerName] = useState('')
  const [roomCode, setRoomCode] = useState('')
  const [hasJoined, setHasJoined] = useState(false)

  useEffect(() => {
    const newSocket = io(`http://${window.location.hostname}:3001`)
    setSocket(newSocket)

    newSocket.on('connect', () => {
      setConnected(true)
      const oldId = localStorage.getItem('outbreak_id')
      const oldRoom = localStorage.getItem('outbreak_room')
      if (oldId && oldRoom) {
        newSocket.emit('reconnect_game', { oldId, roomId: oldRoom })
      }
    })
    
    newSocket.on('disconnect', () => setConnected(false))
    
    newSocket.on('game_state_update', (state) => {
      setGameState(state)
      if (state.me?.id && state.roomId) {
        localStorage.setItem('outbreak_id', state.me.id)
        localStorage.setItem('outbreak_room', state.roomId)
        setHasJoined(true)
      }
    })

    newSocket.on('reconnect_failed', () => {
      localStorage.removeItem('outbreak_id')
      localStorage.removeItem('outbreak_room')
      setHasJoined(false)
    })

    newSocket.on('timer_update', (t) => {
      setTimer(t)
    })

    return () => newSocket.close()
  }, [])

  const joinGame = () => {
    if (socket && playerName.trim() && roomCode.trim()) {
      socket.emit('join_game', { playerName, roomId: roomCode })
      setHasJoined(true)
    }
  }

  const toggleReady = () => { if (socket) socket.emit('toggle_ready') }
  const addBot = () => { if (socket) socket.emit('add_bot') }
  const resetGame = () => { if (socket) socket.emit('reset_game') }
  const rebootBackend = () => { 
    if (socket && window.confirm("Are you sure you want to reboot the entire room and kick all players?")) {
      socket.emit('hard_reset') 
      setHasJoined(false)
      localStorage.removeItem('outbreak_id')
      localStorage.removeItem('outbreak_room')
    }
  }

  const submitAction = (action) => {
    if (socket && gameState?.currentPhase === 'duel') {
      socket.emit('submit_action', action)
    }
  }

  if (!connected) {
    return (
      <div className="h-full w-full bg-black text-red-500 flex flex-col items-center justify-center font-mono">
        <motion.div animate={{ opacity: [0.2, 1, 0.2] }} transition={{ repeat: Infinity, duration: 1.5 }}>
          <h1 className="text-3xl font-bold tracking-widest">ESTABLISHING UPLINK...</h1>
        </motion.div>
      </div>
    )
  }

  if (!hasJoined) {
    return (
      <div className="h-full w-full bg-black text-neutral-300 flex flex-col items-center justify-center font-sans p-6 bg-[url('https://www.transparenttextures.com/patterns/black-scales.png')]">
        <motion.div 
          initial={{ opacity: 0, scale: 0.9 }} animate={{ opacity: 1, scale: 1 }}
          className="w-full max-w-md bg-neutral-900/90 p-10 rounded-xl border-l-4 border-red-600 shadow-2xl flex flex-col items-center"
        >
          <div className="text-4xl md:text-5xl mb-2 md:mb-4">☣️</div>
          <h1 className="text-2xl md:text-4xl font-black tracking-tighter mb-1 text-white text-center">OUTBREAK ARENA</h1>
          <p className="text-red-500 mb-6 md:mb-8 text-xs md:text-sm font-bold tracking-widest">TRUST NO ONE</p>
          
          <input 
            type="text" 
            placeholder="Enter Survivor Alias" 
            className="w-full bg-black border border-neutral-700 text-white px-5 py-4 rounded focus:outline-none focus:border-red-500 focus:ring-1 focus:ring-red-500 mb-4 font-mono"
            value={playerName}
            onChange={(e) => setPlayerName(e.target.value)}
          />
          <input 
            type="text" 
            placeholder="Room Code (e.g. A7X9)" 
            className="w-full bg-black border border-neutral-700 text-white px-5 py-4 rounded focus:outline-none focus:border-red-500 focus:ring-1 focus:ring-red-500 mb-6 font-mono uppercase"
            value={roomCode}
            onChange={(e) => setRoomCode(e.target.value.toUpperCase())}
            onKeyDown={(e) => e.key === 'Enter' && joinGame()}
          />
          <button 
            onClick={joinGame}
            disabled={!playerName.trim() || !roomCode.trim()}
            className="w-full bg-red-600 text-white font-bold py-4 rounded hover:bg-red-700 transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
          >
            ENTER QUARANTINE ZONE
          </button>
        </motion.div>
      </div>
    )
  }

  if (!gameState) return null

  const myData = gameState.me 
  const isEliminated = myData.health === 'eliminated'

  return (
    <div className="h-full w-full bg-black text-neutral-300 font-sans overflow-hidden flex flex-col bg-[url('https://www.transparenttextures.com/patterns/black-scales.png')]">
      
      {/* Header */}
      <header className="p-2 md:p-4 flex justify-between items-center border-b border-neutral-800 bg-neutral-950/80 z-10">
        <div className="flex items-center space-x-2 md:space-x-3">
          <div className="text-2xl md:text-3xl text-red-600">☣️</div>
          <div>
            <h1 className="font-bold tracking-wider text-white text-sm md:text-base">OUTBREAK ARENA</h1>
            <p className="text-[10px] md:text-xs text-red-500 font-medium tracking-widest">
               ROOM: {gameState.roomId} | ROUND {gameState.roundNumber} / {gameState.maxRounds}
            </p>
          </div>
        </div>
        <div className="flex items-center space-x-2 md:space-x-4">
           {gameState.currentPhase !== 'lobby' && myData.health === 'human' && <span className="px-2 py-1 md:px-3 md:py-1 bg-emerald-900/50 text-emerald-400 border border-emerald-800 rounded font-bold text-[10px] md:text-sm">{myData.subRole === 'human' ? 'HUMAN' : myData.subRole.replace('_', ' ').toUpperCase()}</span>}
           {gameState.currentPhase !== 'lobby' && myData.health === 'zombie' && <span className="px-2 py-1 md:px-3 md:py-1 bg-purple-900/50 text-purple-400 border border-purple-800 rounded font-bold text-[10px] md:text-sm">INFECTED</span>}
           {gameState.currentPhase !== 'lobby' && myData.health === 'eliminated' && <span className="px-2 py-1 md:px-3 md:py-1 bg-neutral-900/50 text-neutral-500 border border-neutral-800 rounded font-bold text-[10px] md:text-sm line-through">ELIMINATED</span>}
        </div>
      </header>

      {/* Main Content */}
      <main className="flex-1 flex flex-col relative overflow-y-auto overflow-x-hidden">
        
        <AnimatePresence mode="wait">
          
          {/* LOBBY */}
          {gameState.currentPhase === 'lobby' && (
            <motion.div key="lobby" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} className="flex-1 flex flex-col items-center justify-center p-6 pb-12 md:pb-6 relative">
              
              {myData.isHost && (
                <button onClick={rebootBackend} className="absolute top-4 right-4 text-xs font-bold text-red-700 hover:text-red-500 border border-red-900/50 hover:border-red-500 bg-red-950/30 px-3 py-1 rounded transition-colors">
                  ⚠️ REBOOT ROOM
                </button>
              )}

              <h2 className="text-2xl md:text-4xl font-black mb-1 md:mb-2 text-white mt-4 md:mt-8">ASSEMBLING SURVIVORS</h2>
              <p className="text-neutral-500 mb-4 md:mb-6 text-sm md:text-base font-mono">{gameState.players.length} FOUND (Min 8)</p>
              
              <div className="grid grid-cols-2 md:grid-cols-4 gap-2 md:gap-4 mb-4 md:mb-6 w-full max-w-3xl">
                {gameState.players.map(p => (
                  <div key={p.id} className={`bg-neutral-900/50 p-2 md:p-4 border ${p.isReady ? 'border-emerald-600' : 'border-neutral-800'} flex flex-col items-center justify-center aspect-square shadow-lg relative`}>
                    <span className="font-bold truncate w-full text-center text-white text-xs md:text-base">
                      {p.isHost && <span className="mr-1 text-red-500 font-bold">[Host]</span>}
                      {p.name}
                    </span>
                    {p.isBot && <span className="text-[10px] md:text-xs text-red-500 mt-1">[BOT]</span>}
                    <span className="absolute top-2 right-2 text-sm md:text-lg">{p.isReady ? '✅' : '❌'}</span>
                  </div>
                ))}
                {Array.from({ length: Math.max(0, 8 - gameState.players.length) }).map((_, i) => (
                  <div key={`empty-${i}`} className="bg-neutral-950 p-2 md:p-4 border border-neutral-900 border-dashed flex items-center justify-center aspect-square opacity-30">
                    <span className="text-neutral-700 text-xs md:text-base">Empty</span>
                  </div>
                ))}
              </div>

              <div className="flex flex-col md:flex-row gap-4 w-full md:w-auto mb-16 md:mb-12">
                <button onClick={addBot} className="bg-neutral-800 text-neutral-300 px-6 py-3 font-bold hover:bg-neutral-700 transition-colors w-full md:w-auto">
                  +Bot
                </button>
                {gameState.players.length >= 8 ? (
                  <button onClick={toggleReady} className={`${gameState.players.find(p => p.id === myData.id)?.isReady ? 'bg-emerald-600 hover:bg-emerald-700 shadow-[0_0_15px_rgba(5,150,105,0.5)]' : 'bg-red-600 hover:bg-red-700 shadow-[0_0_15px_rgba(220,38,38,0.5)]'} text-white px-8 py-3 font-bold transition-all w-full md:w-auto`}>
                    {gameState.players.find(p => p.id === myData.id)?.isReady ? 'CANCEL READY' : 'READY'}
                  </button>
                ) : (
                  <p className="py-3 px-6 text-neutral-600 text-center w-full md:w-auto">Need at least 8 to play</p>
                )}
              </div>
            </motion.div>
          )}

          {/* ROLE REVEAL PHASE */}
          {gameState.currentPhase === 'role_reveal' && (
            <motion.div key="role_reveal" initial={{ opacity: 0, scale: 0.5 }} animate={{ opacity: 1, scale: 1 }} exit={{ opacity: 0, scale: 1.5 }} className="flex-1 flex flex-col items-center justify-center p-6 pb-12 md:pb-6 text-center">
              <h2 className="text-xl md:text-3xl font-bold text-neutral-500 tracking-widest mb-4">YOUR ROLE IS</h2>
              <div className={`p-6 md:p-12 border-4 ${myData.health === 'human' ? 'border-emerald-600 bg-emerald-950/40 text-emerald-500' : 'border-purple-600 bg-purple-950/40 text-purple-500'}`}>
                <h1 className="text-4xl md:text-7xl font-black tracking-tighter">
                  {myData.health === 'human' ? (myData.subRole === 'human' ? 'HUMAN' : myData.subRole.replace('_', ' ').toUpperCase()) : 'INFECTED'}
                </h1>
              </div>
              <p className="text-neutral-500 mt-12 font-mono">Game begins in {timer}s...</p>
            </motion.div>
          )}

          {/* SHUFFLE PHASE */}
          {gameState.currentPhase === 'shuffle' && (
            <motion.div key="shuffle" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} className="flex-1 flex flex-col items-center justify-center p-6 pb-12 md:pb-6 text-center">
              <h2 className="text-2xl md:text-5xl font-black text-red-500 tracking-widest mb-8 md:mb-12 animate-pulse text-center">MATCHMAKING</h2>
              
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4 md:gap-8 w-full max-w-4xl">
                {gameState.pairings.map((pair, idx) => (
                  <div key={idx} className="flex items-center justify-between bg-neutral-900 p-4 md:p-6 border border-neutral-700">
                    <span className="text-base md:text-xl font-bold text-white w-1/3 truncate text-right">
                      {gameState.players.find(p => p.id === pair.p1)?.name}
                    </span>
                    <span className="text-lg md:text-2xl font-black text-red-600 w-1/3 text-center">VS</span>
                    <span className="text-base md:text-xl font-bold text-white w-1/3 truncate text-left">
                      {pair.p2 ? gameState.players.find(p => p.id === pair.p2)?.name : 'BYE'}
                    </span>
                  </div>
                ))}
              </div>
            </motion.div>
          )}

          {/* DUEL PHASE */}
          {gameState.currentPhase === 'duel' && (
            <motion.div key="duel" initial={{ scale: 0.95, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} exit={{ opacity: 0 }} className="flex-1 flex flex-col items-center justify-center p-6 pb-12 md:pb-6">
              
              {isEliminated ? (
                 <div className="w-full max-w-4xl mt-12 bg-neutral-900/50 border border-neutral-800 p-12 text-center">
                   <h3 className="text-3xl font-black text-neutral-500 tracking-widest mb-4">YOU HAVE BEEN ELIMINATED</h3>
                   <p className="text-xl text-neutral-600 font-mono">You were fatally wounded. Please wait for the match to conclude.</p>
                 </div>
              ) : myData.opponent ? (
                // DUELIST VIEW
                <div className="w-full max-w-4xl flex flex-col items-center">
                  <div className="text-center mb-8 md:mb-12">
                    <h2 className="text-3xl md:text-5xl font-black text-red-500 tracking-widest mb-2 md:mb-4">ENCOUNTER</h2>
                    <p className="text-xl md:text-2xl text-white">Facing: <span className="font-bold border-b-2 border-red-500">{myData.opponentName}</span></p>
                    <p className="text-neutral-500 mt-2 md:mt-4 font-mono">{timer}s to lock in.</p>
                  </div>

                  <div className="w-full max-w-4xl">
                    <h3 className="text-neutral-400 mb-6 font-bold tracking-widest text-sm text-center">YOUR INVENTORY (CHOOSE ONE)</h3>
                    
                    <div className="grid grid-cols-5 gap-1 md:gap-4">
                      <button onClick={() => submitAction('none')} disabled={myData.lockedIn} className={`p-1 py-2 md:p-6 border flex flex-col items-center transition-all ${myData.lockedIn ? 'opacity-50' : 'hover:bg-neutral-800'} border-neutral-700 bg-neutral-900`}>
                         <span className="text-xl md:text-4xl mb-1 md:mb-2">🛡️</span>
                         <span className="font-bold text-white text-[8px] md:text-base">IGNORE</span>
                      </button>
                      <button onClick={() => submitAction('zombie')} disabled={myData.lockedIn || myData.inventory.zombie === 0} className={`p-1 py-2 md:p-6 border flex flex-col items-center transition-all ${myData.lockedIn || myData.inventory.zombie === 0 ? 'opacity-30 grayscale' : 'hover:bg-purple-900/30'} border-purple-800 bg-purple-950/20`}>
                         <span className="text-xl md:text-4xl mb-1 md:mb-2">🧟</span>
                         <span className="font-bold text-purple-400 text-[8px] md:text-base">INFECT</span>
                         <span className="text-[10px] md:text-xs mt-1 md:mt-2 bg-black px-1 md:px-2 py-0.5 md:py-1 rounded">x{myData.inventory.zombie}</span>
                      </button>
                      <button onClick={() => submitAction('shotgun')} disabled={myData.lockedIn || myData.inventory.shotgun === 0 || myData.health === 'zombie'} className={`p-1 py-2 md:p-6 border flex flex-col items-center transition-all ${myData.lockedIn || myData.inventory.shotgun === 0 || myData.health === 'zombie' ? 'opacity-30 grayscale' : 'hover:bg-red-900/30'} border-red-800 bg-red-950/20`}>
                         <span className="text-xl md:text-4xl mb-1 md:mb-2">🔫</span>
                         <span className="font-bold text-red-500 text-[8px] md:text-base">SHOTGUN</span>
                         <span className="text-[10px] md:text-xs mt-1 md:mt-2 bg-black px-1 md:px-2 py-0.5 md:py-1 rounded">x{myData.inventory.shotgun}</span>
                      </button>
                      <button onClick={() => submitAction('vaccine')} disabled={myData.lockedIn || myData.inventory.vaccine === 0} className={`p-1 py-2 md:p-6 border flex flex-col items-center transition-all ${myData.lockedIn || myData.inventory.vaccine === 0 ? 'opacity-30 grayscale' : 'hover:bg-emerald-900/30'} border-emerald-800 bg-emerald-950/20`}>
                         <span className="text-xl md:text-4xl mb-1 md:mb-2">🧪</span>
                         <span className="font-bold text-emerald-400 text-[8px] md:text-base">VACCINE</span>
                         <span className="text-[10px] md:text-xs mt-1 md:mt-2 bg-black px-1 md:px-2 py-0.5 md:py-1 rounded">x{myData.inventory.vaccine}</span>
                      </button>
                      <button onClick={() => submitAction('kevlar')} disabled={myData.lockedIn || myData.inventory.kevlar === 0} className={`p-1 py-2 md:p-6 border flex flex-col items-center transition-all ${myData.lockedIn || myData.inventory.kevlar === 0 ? 'opacity-30 grayscale' : 'hover:bg-blue-900/30'} border-blue-800 bg-blue-950/20`}>
                         <span className="text-xl md:text-4xl mb-1 md:mb-2">🦺</span>
                         <span className="font-bold text-blue-400 text-[8px] md:text-base">KEVLAR</span>
                         <span className="text-[10px] md:text-xs mt-1 md:mt-2 bg-black px-1 md:px-2 py-0.5 md:py-1 rounded">x{myData.inventory.kevlar}</span>
                      </button>
                    </div>

                    {myData.lockedIn && <p className="mt-8 text-center text-red-500 font-bold animate-pulse">ACTION LOCKED.</p>}
                  </div>
                </div>
              ) : (
                // BYE VIEW
                <div className="w-full max-w-4xl flex flex-col items-center text-center">
                  <h2 className="text-3xl md:text-4xl font-black text-neutral-500 tracking-widest mb-8 md:mb-12">STANDBY</h2>
                  <p className="text-lg md:text-2xl text-white">You have a BYE this round.</p>
                  <p className="text-sm md:text-xl text-neutral-400 animate-pulse mt-4 md:mt-8">Awaiting other duels to resolve in {timer}s...</p>
                </div>
              )}
            </motion.div>
          )}

          {/* REPORT PHASE */}
          {gameState.currentPhase === 'report' && (
            <motion.div key="report" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} className="flex-1 flex flex-col items-center justify-center p-6 pb-12 md:pb-6">
              
              <h2 className="text-3xl md:text-5xl font-black text-white mb-8 md:mb-12 text-center">ROUND RESOLUTION</h2>

              {/* Card Reveals */}
              {myData.opponent && (
                <div className="flex flex-col md:flex-row items-center justify-center space-y-4 md:space-y-0 space-x-0 md:space-x-12 mb-8 md:mb-16 w-full max-w-4xl">
                   <div className="flex flex-col items-center w-full md:w-auto">
                     <span className="text-neutral-500 font-bold mb-2 tracking-widest text-xs md:text-sm">YOU PLAYED</span>
                     <div className="bg-neutral-900 border border-neutral-700 p-4 md:p-8 w-full md:w-48 text-center flex flex-col items-center justify-center">
                       <span className="text-3xl md:text-4xl mb-2">{myData.myAction === 'none' ? '🛡️' : myData.myAction === 'shotgun' ? '🔫' : myData.myAction === 'vaccine' ? '🧪' : myData.myAction === 'kevlar' ? '🦺' : '🧟'}</span>
                       <span className="text-lg md:text-xl font-bold text-white uppercase">{myData.myAction}</span>
                     </div>
                   </div>

                   <span className="text-2xl md:text-3xl font-black text-red-600 hidden md:block">VS</span>
                   <span className="text-xl font-black text-red-600 md:hidden my-2">VS</span>

                   <div className="flex flex-col items-center w-full md:w-auto">
                     <span className="text-neutral-500 font-bold mb-2 tracking-widest text-xs md:text-sm truncate max-w-xs">{myData.opponentName} PLAYED</span>
                     <div className="bg-neutral-900 border border-neutral-700 p-4 md:p-8 w-full md:w-48 text-center flex flex-col items-center justify-center">
                       <span className="text-3xl md:text-4xl mb-2">{myData.oppAction === 'none' ? '🛡️' : myData.oppAction === 'shotgun' ? '🔫' : myData.oppAction === 'vaccine' ? '🧪' : myData.oppAction === 'kevlar' ? '🦺' : '🧟'}</span>
                       <span className="text-lg md:text-xl font-bold text-white uppercase">{myData.oppAction}</span>
                     </div>
                   </div>
                </div>
              )}
              
              {gameState.reports.length > 0 && (
                <div className="grid grid-cols-3 gap-2 md:gap-8 w-full max-w-3xl mb-8 md:mb-12">
                  <div className="bg-emerald-950/30 border border-emerald-900 p-4 md:p-8 flex flex-col items-center">
                     <span className="text-3xl md:text-5xl mb-2 md:mb-4 text-emerald-500">{gameState.reports[gameState.reports.length-1].humanCount}</span>
                     <span className="text-emerald-600 font-bold tracking-widest text-[10px] md:text-sm">SURVIVORS</span>
                  </div>
                  <div className="bg-purple-950/30 border border-purple-900 p-4 md:p-8 flex flex-col items-center">
                     <span className="text-3xl md:text-5xl mb-2 md:mb-4 text-purple-500">{gameState.reports[gameState.reports.length-1].zombieCount}</span>
                     <span className="text-purple-600 font-bold tracking-widest text-[10px] md:text-sm">INFECTED</span>
                  </div>
                  <div className="bg-neutral-900/50 border border-neutral-800 p-4 md:p-8 flex flex-col items-center">
                     <span className="text-3xl md:text-5xl mb-2 md:mb-4 text-neutral-500">{gameState.reports[gameState.reports.length-1].eliminatedCount}</span>
                     <span className="text-neutral-600 font-bold tracking-widest text-[10px] md:text-sm">CASUALTIES</span>
                  </div>
                </div>
              )}

              <p className="text-neutral-500 font-mono">Next phase begins in {timer}s...</p>
            </motion.div>
          )}

          {/* GAME OVER PHASE */}
          {gameState.currentPhase === 'game_over' && (
            <motion.div key="game_over" initial={{ opacity: 0, scale: 0.9 }} animate={{ opacity: 1, scale: 1 }} exit={{ opacity: 0 }} className="flex-1 flex flex-col items-center justify-start p-6 pb-12 md:p-10 md:pb-10 overflow-y-auto w-full">
              <h1 className={`text-5xl md:text-7xl font-black mb-4 tracking-tighter text-center ${gameState.winner === 'Humans' ? 'text-emerald-500' : 'text-purple-500'}`}>
                {gameState.winner.toUpperCase()} WIN
              </h1>
              
              <div className="flex flex-col md:flex-row items-center gap-4 mb-8 md:mb-12">
                <p className="text-neutral-500 text-sm md:text-xl font-mono text-center">Returning to lobby in {timer}s...</p>
                <button onClick={resetGame} className="bg-neutral-800 hover:bg-neutral-700 text-white font-bold py-2 px-6 rounded text-sm transition-colors border border-neutral-700">
                  RETURN NOW
                </button>
              </div>
              
              <div className="w-full max-w-5xl">
                <h3 className="text-white text-2xl font-bold mb-6 border-b border-neutral-800 pb-2">FINAL STANDINGS</h3>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  {gameState.players.map(p => {
                    const finalData = gameState.allSecretData?.[p.id];
                    if (!finalData) return null;
                    return (
                      <div key={p.id} className={`p-4 border flex justify-between items-center ${finalData.health === 'human' ? 'bg-emerald-950/20 border-emerald-900' : finalData.health === 'zombie' ? 'bg-purple-950/20 border-purple-900' : 'bg-neutral-950 border-neutral-800'}`}>
                        <span className={`font-bold text-lg ${finalData.health === 'eliminated' ? 'text-neutral-600 line-through' : 'text-white'}`}>{p.name}</span>
                        <span className={`font-black tracking-widest ${finalData.health === 'human' ? 'text-emerald-500' : finalData.health === 'zombie' ? 'text-purple-500' : 'text-neutral-600'}`}>
                          {finalData.health.toUpperCase()}
                        </span>
                      </div>
                    )
                  })}
                </div>
              </div>
            </motion.div>
          )}

        </AnimatePresence>
      </main>
    </div>
  )
}

export default App
