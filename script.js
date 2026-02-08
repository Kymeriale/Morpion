const boardElement = document.getElementById('board');
const statusText = document.getElementById('status');
const startBtn = document.getElementById('startBtn');
const modeSelect = document.getElementById('modeSelect');
const sizeSelect = document.getElementById('sizeSelect');
const timeSelect = document.getElementById('timeSelect');
const variantSelect = document.getElementById('variantSelect');
const randomSymbolsCheckbox = document.getElementById('randomSymbols');
const themeToggle = document.getElementById('themeToggle');

let currentPlayer = "X";
let gameState = [];
let gameActive = false;
let gridSize = 3;
let isSoloMode = false;
let winningConditions = [];

let isMisereMode = false;
let isTimedMode = false;

// --- MORPION SOLITAIRE (points + lignes de 5) ---
let isMorpionSolitaireMode = false;
let morpionWidth = 21;
let morpionHeight = 21;
let morpionPoints = []; // boolean[]
let morpionLines = [];  // { points:[{x,y}], dir:{dx,dy}, segments:[{a,b}] }
let morpionSegments = []; // segments existants (pour tests d'intersection)
let morpionSegmentKeys = new Set();
let morpionSelection = []; // indices sélectionnés (max 5)
let morpionVariant = '5D';
let morpionSVG = null;

const CLASSIC_SIZE_OPTIONS_HTML = sizeSelect?.innerHTML || '';
const MORPION_SIZE_OPTIONS_HTML = `
    <option value="15">Grille 15x15</option>
    <option value="21" selected>Grille 21x21</option>
    <option value="27">Grille 27x27</option>
`;

let turnTimerId = null;
let turnTimeLeftSeconds = 0;
let turnTimeLimitSeconds = 10;

// --- ÉTAT ULTIMATE ---
let isUltimateMode = false;
let ultimateBoards = []; // 9 x 9
let ultimateBoardWinners = []; // 9 => "", "X", "O", "D"
let ultimateActiveBoard = -1; // -1 => libre
const ULTIMATE_WIN_CONDITIONS = [
    [0, 1, 2], [3, 4, 5], [6, 7, 8],
    [0, 3, 6], [1, 4, 7], [2, 5, 8],
    [0, 4, 8], [2, 4, 6]
];

let humanSymbol = "X";
let aiSymbol = "O";

// --- THEME ---

function applyTheme(theme) {
    document.body.setAttribute('data-theme', theme);
    if (themeToggle) themeToggle.checked = theme === 'dark';
}

function initTheme() {
    const saved = localStorage.getItem('theme');
    if (saved === 'dark' || saved === 'light') {
        applyTheme(saved);
        return;
    }
    const prefersDark = window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches;
    applyTheme(prefersDark ? 'dark' : 'light');
}

initTheme();

if (themeToggle) {
    themeToggle.addEventListener('change', () => {
        const theme = themeToggle.checked ? 'dark' : 'light';
        applyTheme(theme);
        localStorage.setItem('theme', theme);
    });
}

// --- FONCTIONS D'INITIALISATION ---

function initGame() {
    stopTurnTimer();
    const mode = modeSelect.value;

    isMorpionSolitaireMode = mode === 'morpion_solitaire';
    if (variantSelect) {
        variantSelect.disabled = !isMorpionSolitaireMode;
        morpionVariant = String(variantSelect.value || '5D');
    }

    if (sizeSelect) {
        // Ajuste les tailles disponibles selon le mode
        sizeSelect.innerHTML = isMorpionSolitaireMode ? MORPION_SIZE_OPTIONS_HTML : CLASSIC_SIZE_OPTIONS_HTML;
        sizeSelect.disabled = isUltimateMode;
    }

    if (isMorpionSolitaireMode) {
        // Force un mode local sans IA / sans chrono
        isUltimateMode = false;
        isMisereMode = false;
        isTimedMode = false;
        isSoloMode = false;
        timeSelect.disabled = true;
        initMorpionSolitaireGame();
        return;
    }

    // Quitte le mode morpion solitaire
    boardElement.classList.remove('morpion');

    isUltimateMode = mode === 'ultimate' || mode === 'ultimate_timed' || mode === 'ultimate_solo' || mode === 'ultimate_timed_solo';
    isMisereMode = mode === 'misere_multi' || mode === 'misere_solo';
    isTimedMode = mode === 'timed_multi' || mode === 'timed_solo' || mode === 'ultimate_timed' || mode === 'ultimate_timed_solo';
    isSoloMode = mode === 'solo' || mode === 'misere_solo' || mode === 'timed_solo' || mode === 'ultimate_solo' || mode === 'ultimate_timed_solo';

    // Par défaut: humain = X, IA = O
    humanSymbol = "X";
    aiSymbol = "O";
    const randomize = !!randomSymbolsCheckbox?.checked;
    if (isSoloMode && randomize) {
        // En solo: on tire au sort qui est X (donc qui commence)
        if (Math.random() < 0.5) {
            humanSymbol = "O";
            aiSymbol = "X";
        }
    }

    if (isTimedMode) {
        const parsed = parseInt(timeSelect.value);
        turnTimeLimitSeconds = Number.isFinite(parsed) && parsed > 0 ? parsed : 10;
        timeSelect.disabled = false;
    } else {
        timeSelect.disabled = true;
    }

    if (isUltimateMode) {
        // Ultimate est fixé en 3x3 (9 sous-grilles)
        sizeSelect.value = '3';
        sizeSelect.disabled = true;
        initUltimateGame();
        if (isSoloMode && gameActive && currentPlayer === aiSymbol) {
            setTimeout(makeUltimateAIMove, 500);
        }
        return;
    }

    sizeSelect.disabled = false;

    // Mode classique
    gridSize = parseInt(sizeSelect.value);
    currentPlayer = "X";
    gameActive = true;
    gameState = Array(gridSize * gridSize).fill("");

    // En multi: si "X/O aléatoires" est coché, on tire au sort le joueur qui commence
    if (!isSoloMode && randomize) {
        currentPlayer = Math.random() < 0.5 ? "X" : "O";
    }

    // Mise à jour du CSS pour la taille
    updateCSSVariables(gridSize);

    // Génération des conditions de victoire mathématiques
    generateWinningConditions(gridSize);

    // Création de la grille HTML
    createBoardHTML(gridSize);
    boardElement.classList.remove('ultimate');

    renderStatusClassic();
    if (isTimedMode) startTurnTimer();

    // Si l'IA commence (solo avec humain=O), elle joue tout de suite
    if (isSoloMode && gameActive && currentPlayer === aiSymbol) {
        setTimeout(makeAIMove, 500);
    }
}

// --- MORPION SOLITAIRE ---

function xyToIndex(x, y, width) {
    return y * width + x;
}

function indexToXY(index, width) {
    const y = Math.floor(index / width);
    const x = index - y * width;
    return { x, y };
}

function dirGroup(dx, dy) {
    // Normalise pour grouper (dx,dy) et (-dx,-dy)
    if (dx < 0 || (dx === 0 && dy < 0)) return { dx: -dx, dy: -dy };
    return { dx, dy };
}

function cross2(ax, ay, bx, by) {
    return ax * by - ay * bx;
}

function dot2(ax, ay, bx, by) {
    return ax * bx + ay * by;
}

function onSegment(ax, ay, bx, by, cx, cy) {
    // C sur le segment AB (colinéaire déjà vérifiée)
    return Math.min(ax, bx) <= cx && cx <= Math.max(ax, bx) && Math.min(ay, by) <= cy && cy <= Math.max(ay, by);
}

function orientation(ax, ay, bx, by, cx, cy) {
    const v = cross2(bx - ax, by - ay, cx - ax, cy - ay);
    if (v === 0) return 0;
    return v > 0 ? 1 : 2;
}

function segmentsIntersect(a, b, c, d, includeEndpoints = true) {
    const o1 = orientation(a.x, a.y, b.x, b.y, c.x, c.y);
    const o2 = orientation(a.x, a.y, b.x, b.y, d.x, d.y);
    const o3 = orientation(c.x, c.y, d.x, d.y, a.x, a.y);
    const o4 = orientation(c.x, c.y, d.x, d.y, b.x, b.y);

    if (o1 !== o2 && o3 !== o4) return true;

    // Cas colinéaires (touchent sur un point)
    if (o1 === 0 && onSegment(a.x, a.y, b.x, b.y, c.x, c.y)) return includeEndpoints;
    if (o2 === 0 && onSegment(a.x, a.y, b.x, b.y, d.x, d.y)) return includeEndpoints;
    if (o3 === 0 && onSegment(c.x, c.y, d.x, d.y, a.x, a.y)) return includeEndpoints;
    if (o4 === 0 && onSegment(c.x, c.y, d.x, d.y, b.x, b.y)) return includeEndpoints;
    return false;
}

function morpionSegmentKey(a, b) {
    // Segment unitaire, clé indépendante du sens
    const k1 = `${a.x},${a.y}`;
    const k2 = `${b.x},${b.y}`;
    return k1 < k2 ? `${k1}|${k2}` : `${k2}|${k1}`;
}

function updateCSSVariablesForMorpion(size) {
    const root = document.documentElement;
    root.style.setProperty('--grid-size', size);
    // Petites cases pour grandes grilles
    let cellDim = '26px';
    if (size >= 21) cellDim = '22px';
    if (size >= 27) cellDim = '18px';
    root.style.setProperty('--cell-dimension', cellDim);
    root.style.setProperty('--font-size', '0');
}

function createMorpionBoardHTML(width, height) {
    boardElement.innerHTML = '';
    for (let i = 0; i < width * height; i++) {
        const cell = document.createElement('div');
        cell.classList.add('cell');
        cell.setAttribute('data-index', String(i));
        cell.addEventListener('click', handleMorpionCellClick);
        boardElement.appendChild(cell);
    }

    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    svg.classList.add('morpion-overlay');
    svg.setAttribute('width', '100%');
    svg.setAttribute('height', '100%');
    svg.setAttribute('viewBox', `0 0 ${boardElement.clientWidth} ${boardElement.clientHeight}`);
    boardElement.appendChild(svg);
    morpionSVG = svg;
}

function morpionSetDotClass(index, hasDot) {
    const cell = document.querySelector(`.cell[data-index='${index}']`);
    if (!cell) return;
    cell.classList.toggle('dot', !!hasDot);
}

function morpionClearSelection() {
    for (const idx of morpionSelection) {
        const cell = document.querySelector(`.cell[data-index='${idx}']`);
        if (cell) cell.classList.remove('selected');
    }
    morpionSelection = [];
}

function morpionRenderStatus(message = '') {
    const base = `Morpion Solitaire — Variante: <span>${morpionVariant}</span> — Lignes: <span>${morpionLines.length}</span>`;
    if (message) {
        statusText.innerHTML = `${base}<br>${message}`;
        return;
    }
    statusText.innerHTML = `${base}<br>Sélectionnez 5 points alignés (dont 1 vide) : le point vide est ajouté.`;
}

function initMorpionSolitaireGame() {
    stopTurnTimer();
    gameActive = true;

    const parsed = parseInt(sizeSelect.value);
    const size = Number.isFinite(parsed) && parsed > 0 ? parsed : 21;
    morpionWidth = size;
    morpionHeight = size;

    updateCSSVariablesForMorpion(size);

    boardElement.classList.remove('ultimate');
    boardElement.classList.add('morpion');

    morpionPoints = Array(morpionWidth * morpionHeight).fill(false);
    morpionLines = [];
    morpionSegments = [];
    morpionSegmentKeys = new Set();
    morpionSelection = [];

    createMorpionBoardHTML(morpionWidth, morpionHeight);

    // Seed "règle classique" : une croix de 36 points (barres 10x2)
    const cx = Math.floor(morpionWidth / 2);
    const cy = Math.floor(morpionHeight / 2);
    for (let y = cy - 5; y <= cy + 4; y++) {
        for (let x = cx - 1; x <= cx; x++) {
            if (x < 0 || y < 0 || x >= morpionWidth || y >= morpionHeight) continue;
            const idx = xyToIndex(x, y, morpionWidth);
            morpionPoints[idx] = true;
        }
    }
    for (let y = cy - 1; y <= cy; y++) {
        for (let x = cx - 5; x <= cx + 4; x++) {
            if (x < 0 || y < 0 || x >= morpionWidth || y >= morpionHeight) continue;
            const idx = xyToIndex(x, y, morpionWidth);
            morpionPoints[idx] = true;
        }
    }

    for (let i = 0; i < morpionPoints.length; i++) {
        if (morpionPoints[i]) morpionSetDotClass(i, true);
    }

    morpionRenderStatus();
}

function handleMorpionCellClick(e) {
    if (!isMorpionSolitaireMode || !gameActive) return;
    const cell = e.target;
    const idx = parseInt(cell.getAttribute('data-index'));
    if (!Number.isFinite(idx)) return;

    // Toggle sélection
    const pos = morpionSelection.indexOf(idx);
    if (pos !== -1) {
        morpionSelection.splice(pos, 1);
        cell.classList.remove('selected');
        return;
    }
    if (morpionSelection.length >= 5) return;
    morpionSelection.push(idx);
    cell.classList.add('selected');

    if (morpionSelection.length === 5) {
        morpionTryCommitSelection();
    }
}

function morpionTryCommitSelection() {
    const result = morpionValidateSelection(morpionSelection);
    if (!result.ok) {
        morpionRenderStatus(result.message);
        morpionClearSelection();
        return;
    }

    // Applique le coup : ajoute le nouveau point
    const newIdx = result.newPointIndex;
    morpionPoints[newIdx] = true;
    morpionSetDotClass(newIdx, true);

    // Enregistre la ligne
    morpionLines.push({
        points: result.orderedPoints,
        dir: result.dir,
        perp: result.perp,
        sMin: result.sMin,
        sMax: result.sMax
    });
    for (const seg of result.segments) {
        morpionSegments.push(seg);
        morpionSegmentKeys.add(morpionSegmentKey(seg.a, seg.b));
    }

    morpionDrawLine(result.orderedPoints);
    morpionClearSelection();
    morpionRenderStatus('Coup validé.');
}

function morpionValidateSelection(selectedIndices) {
    if (selectedIndices.length !== 5) return { ok: false, message: 'Sélection incomplète.' };
    const uniq = new Set(selectedIndices);
    if (uniq.size !== 5) return { ok: false, message: 'Points dupliqués.' };

    const pts = selectedIndices.map(i => indexToXY(i, morpionWidth));

    // Directions possibles (8 directions mais on teste via ces 4 + normalisation)
    const dirs = [
        { dx: 1, dy: 0 },
        { dx: 0, dy: 1 },
        { dx: 1, dy: 1 },
        { dx: 1, dy: -1 }
    ];

    let found = null;
    for (const d of dirs) {
        const perpVals = pts.map(p => cross2(p.x, p.y, d.dx, d.dy));
        const perp = perpVals[0];
        if (!perpVals.every(v => v === perp)) continue;

        const sVals = pts.map(p => dot2(p.x, p.y, d.dx, d.dy));
        const sMin = Math.min(...sVals);
        const sMax = Math.max(...sVals);
        if (sMax - sMin !== 4) continue;

        const sSet = new Set(sVals);
        let consecutive = true;
        for (let s = sMin; s <= sMax; s++) {
            if (!sSet.has(s)) { consecutive = false; break; }
        }
        if (!consecutive) continue;

        // Ordonne les points du segment de longueur 5
        const ordered = pts
            .map((p, idx) => ({ p, idx, s: sVals[idx] }))
            .sort((a, b) => a.s - b.s)
            .map(x => x.p);

        found = {
            dir: dirGroup(d.dx, d.dy),
            rawDir: d,
            perp,
            sMin,
            sMax,
            ordered
        };
        break;
    }

    if (!found) return { ok: false, message: 'Les 5 points doivent être consécutifs et alignés (H/V/diagonales).' };

    // Règle classique : exactement 1 nouveau point
    const orderedIndices = found.ordered.map(p => xyToIndex(p.x, p.y, morpionWidth));
    const empties = orderedIndices.filter(i => !morpionPoints[i]);
    if (empties.length !== 1) {
        return { ok: false, message: 'Il faut exactement 1 point vide (le nouveau point) + 4 points déjà présents.' };
    }

    // Segments unitaires (4 segments)
    const segments = [];
    for (let i = 0; i < found.ordered.length - 1; i++) {
        segments.push({ a: found.ordered[i], b: found.ordered[i + 1] });
    }

    // Interdiction de réutiliser un segment (empiètement)
    for (const seg of segments) {
        const key = morpionSegmentKey(seg.a, seg.b);
        if (morpionSegmentKeys.has(key)) {
            return { ok: false, message: 'Ligne invalide : chevauchement (segment déjà utilisé).' };
        }
    }

    // Variantes
    if (morpionVariant === '5D') {
        // Disjoint : aucun croisement/toucher (y compris extrémités)
        for (const seg of segments) {
            for (const ex of morpionSegments) {
                if (segmentsIntersect(seg.a, seg.b, ex.a, ex.b, true)) {
                    return { ok: false, message: '5D : la ligne ne doit pas toucher/croiser une autre ligne.' };
                }
            }
        }
    }

    if (morpionVariant === '5T') {
        // Touching autorisé (croisements), mais pas d'alignement parfait :
        // si une autre ligne est colinéaire (même direction + même "perp"), elle ne peut partager aucun point.
        const newDir = found.dir;
        const newPointSet = new Set(orderedIndices);

        for (const line of morpionLines) {
            const oldDir = dirGroup(line.dir.dx, line.dir.dy);
            if (oldDir.dx !== newDir.dx || oldDir.dy !== newDir.dy) continue;
            if (line.perp !== found.perp) continue;
            for (const p of line.points) {
                const idx = xyToIndex(p.x, p.y, morpionWidth);
                if (newPointSet.has(idx)) {
                    return { ok: false, message: '5T : alignement parfait interdit (ligne colinéaire qui touche une autre ligne).' };
                }
            }
        }
    }

    return {
        ok: true,
        message: 'OK',
        orderedPoints: found.ordered,
        newPointIndex: empties[0],
        dir: found.dir,
        perp: found.perp,
        sMin: found.sMin,
        sMax: found.sMax,
        segments
    };
}

function morpionCellCenter(x, y) {
    const idx = xyToIndex(x, y, morpionWidth);
    const cell = document.querySelector(`.cell[data-index='${idx}']`);
    if (!cell) return null;
    // offsetLeft/Top relatif au parent (board)
    return {
        cx: cell.offsetLeft + cell.offsetWidth / 2,
        cy: cell.offsetTop + cell.offsetHeight / 2
    };
}

function morpionDrawLine(orderedPoints) {
    if (!morpionSVG || orderedPoints.length < 2) return;
    const a = orderedPoints[0];
    const b = orderedPoints[orderedPoints.length - 1];
    const ca = morpionCellCenter(a.x, a.y);
    const cb = morpionCellCenter(b.x, b.y);
    if (!ca || !cb) return;

    // Met à jour le viewBox (en cas de variations de layout)
    morpionSVG.setAttribute('viewBox', `0 0 ${boardElement.clientWidth} ${boardElement.clientHeight}`);

    const lineEl = document.createElementNS('http://www.w3.org/2000/svg', 'line');
    lineEl.setAttribute('x1', String(ca.cx));
    lineEl.setAttribute('y1', String(ca.cy));
    lineEl.setAttribute('x2', String(cb.cx));
    lineEl.setAttribute('y2', String(cb.cy));
    lineEl.setAttribute('stroke', 'var(--primary)');
    lineEl.setAttribute('stroke-width', '4');
    lineEl.setAttribute('stroke-linecap', 'round');
    lineEl.setAttribute('opacity', '0.95');
    morpionSVG.appendChild(lineEl);
}

function updateCSSVariables(size) {
    const root = document.documentElement;
    root.style.setProperty('--grid-size', size);
    // Ajuste la taille des cases pour que les grandes grilles rentrent à l'écran
    let cellDim = '100px';
    let fontSize = '3rem';
    if (size === 4) { cellDim = '80px'; fontSize = '2.5rem'; }
    if (size === 5) { cellDim = '65px'; fontSize = '2rem'; }
    root.style.setProperty('--cell-dimension', cellDim);
    root.style.setProperty('--font-size', fontSize);
}

function createBoardHTML(size) {
    boardElement.innerHTML = ''; // Nettoie la grille existante
    for (let i = 0; i < size * size; i++) {
        const cell = document.createElement('div');
        cell.classList.add('cell');
        cell.setAttribute('data-index', i);
        cell.addEventListener('click', handleCellClick);
        boardElement.appendChild(cell);
    }
}

// Génère dynamiquement les lignes, colonnes et diagonales gagnantes pour une taille N
function generateWinningConditions(size) {
    winningConditions = [];
    // Lignes et Colonnes
    for (let i = 0; i < size; i++) {
        let row = [];
        let col = [];
        for (let j = 0; j < size; j++) {
            row.push(i * size + j);
            col.push(j * size + i);
        }
        winningConditions.push(row);
        winningConditions.push(col);
    }
    // Diagonales
    let diag1 = [];
    let diag2 = [];
    for (let i = 0; i < size; i++) {
        diag1.push(i * size + i);
        diag2.push(i * size + (size - 1 - i));
    }
    winningConditions.push(diag1);
    winningConditions.push(diag2);
}


// --- LOGIQUE DE JEU ---

function handleCellClick(e) {
    if (isUltimateMode) return;
    if (isSoloMode && currentPlayer === aiSymbol) return; // Empêche de jouer pendant le tour de l'IA
    const clickedCell = e.target;
    const clickedCellIndex = parseInt(clickedCell.getAttribute('data-index'));

    if (gameState[clickedCellIndex] !== "" || !gameActive) return;

    playMove(clickedCell, clickedCellIndex);
    
    // Si c'est le mode solo, que la partie continue, et que c'est au tour de O
    if (isSoloMode && gameActive && currentPlayer === aiSymbol) {
        // Petit délai pour que l'IA ne joue pas instantanément
        setTimeout(makeAIMove, 500);
    }
}

function playMove(cell, index) {
    stopTurnTimer();
    gameState[index] = currentPlayer;
    cell.innerText = currentPlayer;
    cell.classList.add(currentPlayer.toLowerCase(), 'taken');
    checkResult();
}

// --- IA CLASSIQUE (améliorée) ---

function getClassicWinner(state) {
    for (let i = 0; i < winningConditions.length; i++) {
        const cond = winningConditions[i];
        const v = state[cond[0]];
        if (v === "") continue;
        if (cond.every(idx => state[idx] === v)) return v;
    }
    if (!state.includes("")) return "D";
    return "";
}

function getMisereWinner(state) {
    // En misère: si X aligne, X perd => gagnant O, et inversement.
    for (let i = 0; i < winningConditions.length; i++) {
        const cond = winningConditions[i];
        const v = state[cond[0]];
        if (v === "") continue;
        if (cond.every(idx => state[idx] === v)) return v === "X" ? "O" : "X";
    }
    if (!state.includes("")) return "D";
    return "";
}

function classicMinimax(state, playerToMove, depth, alpha, beta) {
    const ai = aiSymbol;
    const human = humanSymbol;

    const winner = isMisereMode ? getMisereWinner(state) : getClassicWinner(state);
    if (winner !== "") {
        if (winner === "D") return 0;
        if (winner === ai) return 10 - depth;
        if (winner === human) return depth - 10;
        return 0;
    }

    const isMaximizing = playerToMove === ai;
    let bestScore = isMaximizing ? -Infinity : Infinity;

    for (let i = 0; i < state.length; i++) {
        if (state[i] !== "") continue;
        state[i] = playerToMove;
        const score = classicMinimax(state, playerToMove === "X" ? "O" : "X", depth + 1, alpha, beta);
        state[i] = "";

        if (isMaximizing) {
            bestScore = Math.max(bestScore, score);
            alpha = Math.max(alpha, bestScore);
        } else {
            bestScore = Math.min(bestScore, score);
            beta = Math.min(beta, bestScore);
        }
        if (beta <= alpha) break;
    }

    return bestScore;
}

function findImmediateClassicMove(state, playerSymbol) {
    for (let i = 0; i < state.length; i++) {
        if (state[i] !== "") continue;
        state[i] = playerSymbol;
        const winner = isMisereMode ? getMisereWinner(state) : getClassicWinner(state);
        state[i] = "";
        if (winner === playerSymbol) return i;
    }
    return -1;
}

function createsLineFor(state, playerSymbol, index) {
    if (state[index] !== "") return false;
    state[index] = playerSymbol;
    let hasLine = false;
    for (const cond of winningConditions) {
        const v = state[cond[0]];
        if (v === "") continue;
        if (cond.every(i => state[i] === v) && v === playerSymbol) {
            hasLine = true;
            break;
        }
    }
    state[index] = "";
    return hasLine;
}

function chooseBestClassicMove() {
    const ai = aiSymbol;
    const human = humanSymbol;
    const state = gameState.slice();

    const empty = [];
    for (let i = 0; i < state.length; i++) if (state[i] === "") empty.push(i);
    if (empty.length === 0) return -1;

    // 3x3: minimax (jeu parfait)
    if (gridSize === 3) {
        let bestScore = -Infinity;
        let bestMove = empty[0];
        for (const idx of empty) {
            state[idx] = ai;
            const score = classicMinimax(state, human, 0, -Infinity, Infinity);
            state[idx] = "";
            if (score > bestScore) {
                bestScore = score;
                bestMove = idx;
            }
        }
        return bestMove;
    }

    // 4x4/5x5: heuristiques (gagner/bloquer/centre)
    const winNow = findImmediateClassicMove(state, ai);
    if (winNow !== -1) return winNow;

    const block = findImmediateClassicMove(state, human);
    if (block !== -1) return block;

    if (isMisereMode) {
        const safe = empty.filter(i => !createsLineFor(state, ai, i));
        if (safe.length > 0) {
            const center = Math.floor((gridSize * gridSize) / 2);
            if (safe.includes(center)) return center;
            return safe[Math.floor(Math.random() * safe.length)];
        }
    }

    const center = Math.floor((gridSize * gridSize) / 2);
    if (state[center] === "") return center;

    return empty[Math.floor(Math.random() * empty.length)];
}

// IA (utilise minimax / heuristiques selon taille)
function makeAIMove() {
    if (!gameActive) return;
    if (!isSoloMode) return;
    if (currentPlayer !== aiSymbol) return;

    const idx = chooseBestClassicMove();
    if (idx === -1) return;
    const cellElement = document.querySelector(`.cell[data-index='${idx}']`);
    if (!cellElement) return;
    playMove(cellElement, idx);
}


function checkResult() {
    let roundWon = false;

    // Vérification dynamique (fonctionne pour 3x3, 4x4, 5x5)
    for (let i = 0; i < winningConditions.length; i++) {
        const condition = winningConditions[i]; // Ex: [0, 1, 2]
        let firstValue = gameState[condition[0]];
        
        if (firstValue === "") continue;
        
        // On vérifie si toutes les cases de cette condition sont identiques à la première
        roundWon = condition.every(index => gameState[index] === firstValue);

        if (roundWon) {
            break;
        }
    }

    if (roundWon) {
        if (isMisereMode) {
            const winner = currentPlayer === "X" ? "O" : "X";
            statusText.innerHTML = `Le joueur <span>${winner}</span> a gagné ! <br>(Variante perdant : <span>${currentPlayer}</span> a aligné et perd)`;
        } else {
            statusText.innerHTML = `Le joueur <span>${currentPlayer}</span> a gagné !`;
        }
        gameActive = false;
        return;
    }

    if (!gameState.includes("")) {
        statusText.innerText = "Match nul !";
        gameActive = false;
        return;
    }

    currentPlayer = currentPlayer === "X" ? "O" : "X";
    renderStatusClassic();
    if (isTimedMode && gameActive) startTurnTimer();
}

function getSoloInfoHTML() {
    if (!isSoloMode) return '';
    return ` <br>Vous: <span>${humanSymbol}</span> | IA: <span>${aiSymbol}</span>`;
}

function renderStatusClassic() {
    if (!isTimedMode) {
        statusText.innerHTML = `C'est au tour des <span>${currentPlayer}</span>${getSoloInfoHTML()}`;
        return;
    }
    statusText.innerHTML = `C'est au tour des <span>${currentPlayer}</span> — Temps : <span id="timeLeft">${turnTimeLeftSeconds || turnTimeLimitSeconds}</span>s${getSoloInfoHTML()}`;
}

function stopTurnTimer() {
    if (turnTimerId) {
        clearInterval(turnTimerId);
        turnTimerId = null;
    }
}

function startTurnTimer() {
    stopTurnTimer();
    turnTimeLeftSeconds = turnTimeLimitSeconds;
    renderStatusClassic();

    turnTimerId = setInterval(() => {
        if (!gameActive) {
            stopTurnTimer();
            return;
        }
        turnTimeLeftSeconds -= 1;
        const timeSpan = document.getElementById('timeLeft');
        if (timeSpan) timeSpan.textContent = String(turnTimeLeftSeconds);
        if (turnTimeLeftSeconds <= 0) {
            stopTurnTimer();
            gameActive = false;
            const winner = currentPlayer === "X" ? "O" : "X";
            statusText.innerHTML = `Temps écoulé ! Le joueur <span>${winner}</span> gagne.`;
            if (isUltimateMode) updateUltimateActiveVisuals();
        }
    }, 1000);
}

// --- ULTIMATE MORPION ---

function initUltimateGame() {
    stopTurnTimer();
    currentPlayer = "X";
    gameActive = true;

    ultimateBoards = Array.from({ length: 9 }, () => Array(9).fill(""));
    ultimateBoardWinners = Array(9).fill("");
    ultimateActiveBoard = -1;

    boardElement.classList.add('ultimate');
    boardElement.innerHTML = '';

    for (let b = 0; b < 9; b++) {
        const sub = document.createElement('div');
        sub.className = 'sub-board';
        sub.setAttribute('data-board', String(b));

        for (let c = 0; c < 9; c++) {
            const cell = document.createElement('div');
            cell.className = 'u-cell';
            cell.setAttribute('data-board', String(b));
            cell.setAttribute('data-cell', String(c));
            cell.addEventListener('click', handleUltimateCellClick);
            sub.appendChild(cell);
        }

        boardElement.appendChild(sub);
    }

    updateUltimateActiveVisuals();
    renderStatusUltimate();
    if (isTimedMode) startTurnTimer();
}

function handleUltimateCellClick(e) {
    if (!isUltimateMode || !gameActive) return;
    if (isSoloMode && currentPlayer === aiSymbol) return; // Empêche de jouer pendant le tour de l'IA

    const cellEl = e.target;
    const boardIndex = parseInt(cellEl.getAttribute('data-board'));
    const cellIndex = parseInt(cellEl.getAttribute('data-cell'));

    if (ultimateBoardWinners[boardIndex] !== "") return;
    if (ultimateActiveBoard !== -1 && boardIndex !== ultimateActiveBoard) return;
    if (ultimateBoards[boardIndex][cellIndex] !== "") return;

    stopTurnTimer();

    ultimateApplyMove(boardIndex, cellIndex, cellEl);
    if (isSoloMode && gameActive && currentPlayer === aiSymbol) {
        setTimeout(makeUltimateAIMove, 500);
    }
}

function ultimateApplyMove(boardIndex, cellIndex, cellEl) {
    ultimateBoards[boardIndex][cellIndex] = currentPlayer;
    cellEl.textContent = currentPlayer;
    cellEl.classList.add(currentPlayer.toLowerCase(), 'taken');

    const subResult = get3x3Result(ultimateBoards[boardIndex]);
    if (subResult === "X" || subResult === "O") {
        ultimateBoardWinners[boardIndex] = subResult;
        markSubBoardFinished(boardIndex);
    } else if (subResult === "D") {
        ultimateBoardWinners[boardIndex] = "D";
        markSubBoardFinished(boardIndex);
    }

    const globalWinner = getGlobalUltimateWinner();
    if (globalWinner) {
        statusText.innerHTML = `Le joueur <span>${globalWinner}</span> a gagné l'Ultimate Morpion !`;
        gameActive = false;
        stopTurnTimer();
        updateUltimateActiveVisuals();
        return;
    }

    if (ultimateBoardWinners.every(w => w !== "")) {
        statusText.innerText = "Match nul !";
        gameActive = false;
        stopTurnTimer();
        updateUltimateActiveVisuals();
        return;
    }

    // La case jouée impose la prochaine sous-grille
    const nextBoard = cellIndex;
    if (ultimateBoardWinners[nextBoard] === "") {
        ultimateActiveBoard = nextBoard;
    } else {
        ultimateActiveBoard = -1;
    }

    currentPlayer = currentPlayer === "X" ? "O" : "X";
    updateUltimateActiveVisuals();
    renderStatusUltimate();
    if (isTimedMode && gameActive) startTurnTimer();
}

function makeUltimateAIMove() {
    if (!isUltimateMode || !isSoloMode || !gameActive) return;
    if (currentPlayer !== aiSymbol) return;

    const chosen = chooseBestUltimateMove();
    if (!chosen) return;
    const cellEl = document.querySelector(`.u-cell[data-board='${chosen.b}'][data-cell='${chosen.c}']`);
    if (!cellEl) return;

    stopTurnTimer();
    ultimateApplyMove(chosen.b, chosen.c, cellEl);
}

function get3x3Result(cells9) {
    for (const cond of ULTIMATE_WIN_CONDITIONS) {
        const v = cells9[cond[0]];
        if (v === "") continue;
        if (cond.every(i => cells9[i] === v)) return v;
    }
    if (cells9.every(v => v !== "")) return "D";
    return "";
}

function getGlobalUltimateWinner() {
    return getGlobalUltimateWinnerFrom(ultimateBoardWinners);
}

function getGlobalUltimateWinnerFrom(winners) {
    // On ignore les sous-grilles nulles (D) pour les lignes gagnantes
    const meta = winners.map(w => (w === "D" ? "" : w));
    for (const cond of ULTIMATE_WIN_CONDITIONS) {
        const v = meta[cond[0]];
        if (v === "") continue;
        if (cond.every(i => meta[i] === v)) return v;
    }
    return "";
}

function ultimateGetAllowedBoards(activeBoard, winners) {
    if (activeBoard !== -1 && winners[activeBoard] === "") return [activeBoard];
    const allowed = [];
    for (let i = 0; i < 9; i++) if (winners[i] === "") allowed.push(i);
    return allowed;
}

function ultimateGetLegalMoves(boards, winners, activeBoard) {
    const allowedBoards = ultimateGetAllowedBoards(activeBoard, winners);
    const legal = [];
    for (const b of allowedBoards) {
        for (let c = 0; c < 9; c++) {
            if (boards[b][c] === "") legal.push({ b, c });
        }
    }
    return legal;
}

function ultimateApplyMoveToState(state, move) {
    const boards = state.boards.map(b => b.slice());
    const winners = state.winners.slice();
    const player = state.player;

    boards[move.b][move.c] = player;
    const subResult = get3x3Result(boards[move.b]);
    if (subResult === "X" || subResult === "O") winners[move.b] = subResult;
    else if (subResult === "D") winners[move.b] = "D";

    const globalWinner = getGlobalUltimateWinnerFrom(winners);
    const isDraw = globalWinner === "" && winners.every(w => w !== "");

    const nextBoard = move.c;
    let nextActive = -1;
    if (winners[nextBoard] === "") nextActive = nextBoard;

    return {
        boards,
        winners,
        activeBoard: nextActive,
        player: player === "X" ? "O" : "X",
        terminalWinner: globalWinner,
        terminalDraw: isDraw
    };
}

function scoreLine(cells, me, opp) {
    let meCount = 0;
    let oppCount = 0;
    let empty = 0;
    for (const v of cells) {
        if (v === me) meCount++;
        else if (v === opp) oppCount++;
        else empty++;
    }
    if (meCount > 0 && oppCount > 0) return 0;
    if (meCount === 3) return 100;
    if (oppCount === 3) return -100;
    if (meCount === 2 && empty === 1) return 15;
    if (oppCount === 2 && empty === 1) return -18;
    if (meCount === 1 && empty === 2) return 2;
    if (oppCount === 1 && empty === 2) return -2;
    return 0;
}

function evaluateUltimateState(state, ai = "O", human = "X") {
    const global = getGlobalUltimateWinnerFrom(state.winners);
    if (global === ai) return 10000;
    if (global === human) return -10000;
    if (state.winners.every(w => w !== "")) return 0;

    let score = 0;

    // Meta-grille (victoires de sous-grilles)
    const meta = state.winners.map(w => (w === "D" ? "" : w));
    for (const cond of ULTIMATE_WIN_CONDITIONS) {
        const line = cond.map(i => meta[i]);
        score += scoreLine(line, ai, human);
    }

    // Potentiel local: pondération faible
    for (let b = 0; b < 9; b++) {
        if (state.winners[b] !== "") continue;
        const cells = state.boards[b];
        for (const cond of ULTIMATE_WIN_CONDITIONS) {
            const line = cond.map(i => cells[i]);
            score += 0.6 * scoreLine(line, ai, human);
        }
    }

    // Légère préférence au centre global
    if (state.winners[4] === ai) score += 6;
    if (state.winners[4] === human) score -= 6;

    return score;
}

function ultimateOrderMoves(state, moves, ai = "O", human = "X") {
    const scored = moves.map(m => {
        const after = ultimateApplyMoveToState(state, m);
        let s = 0;
        if (after.terminalWinner === ai) s += 100000;
        if (after.terminalWinner === human) s -= 100000;
        if (after.winners[m.b] === ai) s += 450;
        if (after.winners[m.b] === human) s -= 450;
        // Envoyer l'adversaire dans une sous-grille déjà finie => liberté
        if (after.activeBoard === -1) s -= 10;
        // Centre d'une sous-grille
        if (m.c === 4) s += 6;
        return { m, s };
    });
    scored.sort((a, b) => b.s - a.s);
    return scored.map(x => x.m);
}

function ultimateMinimax(state, depth, maximizing, alpha, beta, ai = "O", human = "X") {
    if (state.terminalWinner === ai) return 10000;
    if (state.terminalWinner === human) return -10000;
    if (state.terminalDraw) return 0;
    if (depth === 0) return evaluateUltimateState(state, ai, human);

    const moves = ultimateGetLegalMoves(state.boards, state.winners, state.activeBoard);
    if (moves.length === 0) return evaluateUltimateState(state, ai, human);

    // Limiter le branching pour rester fluide
    const ordered = ultimateOrderMoves(state, moves, ai, human).slice(0, 12);

    if (maximizing) {
        let best = -Infinity;
        for (const m of ordered) {
            const next = ultimateApplyMoveToState(state, m);
            const val = ultimateMinimax(next, depth - 1, false, alpha, beta, ai, human);
            best = Math.max(best, val);
            alpha = Math.max(alpha, best);
            if (beta <= alpha) break;
        }
        return best;
    }

    let best = Infinity;
    for (const m of ordered) {
        const next = ultimateApplyMoveToState(state, m);
        const val = ultimateMinimax(next, depth - 1, true, alpha, beta, ai, human);
        best = Math.min(best, val);
        beta = Math.min(beta, best);
        if (beta <= alpha) break;
    }
    return best;
}

function chooseBestUltimateMove() {
    const ai = aiSymbol;
    const human = humanSymbol;
    const state = {
        boards: ultimateBoards.map(b => b.slice()),
        winners: ultimateBoardWinners.slice(),
        activeBoard: ultimateActiveBoard,
        player: ai,
        terminalWinner: "",
        terminalDraw: false
    };

    const moves = ultimateGetLegalMoves(state.boards, state.winners, state.activeBoard);
    if (moves.length === 0) return null;

    // Profondeur 2 = IA puis réponse humaine
    const ordered = ultimateOrderMoves(state, moves, ai, human).slice(0, 14);

    let bestMove = ordered[0];
    let bestVal = -Infinity;
    for (const m of ordered) {
        const next = ultimateApplyMoveToState(state, m);
        const val = ultimateMinimax(next, 2, false, -Infinity, Infinity, ai, human);
        if (val > bestVal) {
            bestVal = val;
            bestMove = m;
        }
    }
    return bestMove;
}

function markSubBoardFinished(boardIndex) {
    const sub = document.querySelector(`.sub-board[data-board='${boardIndex}']`);
    if (!sub) return;
    sub.classList.add('finished');
}

function updateUltimateActiveVisuals() {
    const subs = document.querySelectorAll('.sub-board');
    subs.forEach(sub => {
        const b = parseInt(sub.getAttribute('data-board'));
        sub.classList.remove('active');
        if (!gameActive) return;
        if (ultimateBoardWinners[b] !== "") return;
        if (ultimateActiveBoard === -1 || ultimateActiveBoard === b) {
            sub.classList.add('active');
        }
    });
}

function renderStatusUltimate() {
    if (!gameActive) return;
    const timing = isTimedMode
        ? ` — Temps : <span id="timeLeft">${turnTimeLeftSeconds || turnTimeLimitSeconds}</span>s`
        : '';
    const soloInfo = getSoloInfoHTML();
    if (ultimateActiveBoard === -1) {
        statusText.innerHTML = `Ultimate : tour de <span>${currentPlayer}</span> — Choisissez une sous-grille${timing}${soloInfo}`;
    } else {
        statusText.innerHTML = `Ultimate : tour de <span>${currentPlayer}</span> — Jouez dans la sous-grille ${ultimateActiveBoard + 1}${timing}${soloInfo}`;
    }
}


// Lancer la première partie au chargement (optionnel, ou attendre le clic)
// initGame(); 

startBtn.addEventListener('click', initGame);

// Sync UI quand on change le mode (avant de lancer la partie)
if (modeSelect) {
    modeSelect.addEventListener('change', () => {
        const isMorpion = modeSelect.value === 'morpion_solitaire';
        if (variantSelect) variantSelect.disabled = !isMorpion;
        if (sizeSelect) sizeSelect.innerHTML = isMorpion ? MORPION_SIZE_OPTIONS_HTML : CLASSIC_SIZE_OPTIONS_HTML;
    });
}

if (variantSelect) {
    variantSelect.addEventListener('change', () => {
        morpionVariant = String(variantSelect.value || '5D');
        if (isMorpionSolitaireMode) morpionRenderStatus();
    });
}