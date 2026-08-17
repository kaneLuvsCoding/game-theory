# 🧟 Outbreak Arena (Zombie Hunt)

## 🤖 AI Agent System Prompt
You are an expert full-stack developer. Your task is to initialize, architect, and build "Outbreak Arena," an 8-player real-time social deduction web game based on the "Zombie Hunt" mechanics from *Alice in Borderland*.

This game relies entirely on **hidden information** and **simultaneous submission**. The backend must act as the absolute source of truth. You must never expose hidden player roles or unplayed cards to the client state until the official reveal phase.

---

## 🛠️ Tech Stack Requirements
*   **Frontend:** React (scaffolded via Vite), Tailwind CSS for rapid UI styling.
*   **Backend:** Node.js, Express, Socket.io (for low-latency real-time game state, timers, and lobby management).
*   **Database & Auth:** Supabase (for persistent user profiles, match history, and authentication).
*   **Version Control:** Git (Initialize a repository immediately).

---

## 📖 Core Game Rules & Mechanics

### Match Setup (8 Players, 5 Rounds)
At the start of the game, the server secretly assigns the following starting hands:
*   **2 Secret Zombies (Patient Zeros):** They do not know each other. They hold 1 *Zombie Card*.
*   **2 Vaccine Holders:** They hold 1 *Vaccine Card*.
*   **4 Normal Humans:** They hold basic hands.
*   *All 8 players* receive 1 *Shotgun Card*.

### Special Action Cards
1.  🧟 **Zombie Card:** Wins any duel. Infects the target, converting them to the Zombie faction next round and giving them a Zombie Card.
2.  🔫 **Shotgun Card:** Single-use. Eliminates an infected player permanently. **Misfire Penalty:** If used on a healthy Human, the card is wasted and the shooter takes a penalty (e.g., loses next turn or loses points).
3.  🧪 **Vaccine Card:** Single-use. Cures an infected player back to Human. **Constraint:** Cannot be used on yourself.

### The Turn Loop (Per Round)
1.  **Phase 1: Discussion (90s):** Open lobby chat. Players bluff, form alliances, and strategize.
2.  **Phase 2: Secret Duel (30s):** The server pairs the 8 players into four 1-on-1 private duels. Each player secretly locks in a card.
3.  **Phase 3: Resolution & Public Count (15s):** The server calculates the duel results simultaneously. It broadcasts the *total* faction count (e.g., "4 Humans, 4 Zombies") but does *not* reveal who is who.

### Win Conditions
*   **Standard Win:** At the end of Round 5, whichever faction has the majority survives and wins.
*   **The 100% Rule (Nash Equilibrium):** If ALL 8 players become Zombies by Round 5, the Zombie faction has a 100% majority. Everyone wins.

---

## 🏗️ Architecture & Implementation Steps

### Step 1: Project Scaffolding
1.  Initialize a Git repository.
2.  Create a `client/` folder with React + Vite. Install Tailwind CSS.
3.  Create a `server/` folder with Node.js. Install `express`, `socket.io`, and `cors`.
4.  Set up Supabase in the `client/` (install `@supabase/supabase-js`) and configure environment variables.

### Step 2: Server-Authoritative State Machine
Draft the core `GameState` manager on the Node.js server. It must track:
*   `lobbyId` and `players` (array of connected socket IDs and Supabase User IDs).
*   `currentPhase` (`lobby`, `discussion`, `duel`, `report`).
*   `secretRoles` (Mapped on the server, NEVER sent to clients en masse).
*   `roundTimers` (Server-side intervals that emit tick events to clients).

### Step 3: WebSocket Event Handlers
Implement the following Socket.io listeners and emitters:
*   `join_lobby`: Validates player count (max 8).
*   `start_game`: Server assigns roles and deals cards secretly to individual sockets.
*   `lock_action`: Server receives a player's card choice for the duel.
*   `phase_transition`: Server broadcasts when moving from Discussion -> Duel -> Report.

### Step 4: Verification
Before building the React UI, write a basic server log output that simulates a full 5-round loop with dummy connections to verify the payoff logic (Infection, Shotgun kills, Vaccine cures) works correctly in memory.
