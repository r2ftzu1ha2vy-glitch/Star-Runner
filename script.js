(() => {
    // =========================
    // CANVAS & BASIC SETUP
    // =========================
    const canvas = document.getElementById('game');
    const ctx = canvas.getContext('2d');

    function resize() {
        const dpr = window.devicePixelRatio || 1;
        const w = window.innerWidth;
        const h = window.innerHeight;

        canvas.style.width = w + 'px';
        canvas.style.height = h + 'px';

        canvas.width = Math.floor(w * dpr);
        canvas.height = Math.floor(h * dpr);

        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    }
    window.addEventListener('resize', resize);
    resize();

    // UI elements
    const titleScreen = document.getElementById('titleScreen');
    const gameOverScreen = document.getElementById('gameOverScreen');
    const pauseScreen = document.getElementById('pauseScreen');
    const startBtn = document.getElementById('startBtn');
    const restartBtn = document.getElementById('restartBtn');
    const scoreText = document.getElementById('scoreText');
    const bestText = document.getElementById('bestText');
    const speedText = document.getElementById('speedText');
    const healthInner = document.getElementById('healthInner');
    const titleStats = document.getElementById('titleStats');
    const finalScoreText = document.getElementById('finalScoreText');
    const gameOverStats = document.getElementById('gameOverStats');

    // Optional UI (if you added them)
    const comboText = document.getElementById('comboText');
    const muteBtn = document.getElementById('muteBtn');

    // =========================
    // GAME STATE
    // =========================
    const STATE = {
        TITLE: 'title',
        RUNNING: 'running',
        PAUSED: 'paused',
        GAME_OVER: 'gameover'
    };

    let gameState = STATE.TITLE;

    // Player
    const player = {
        x: 140,
        y: 0,
        radius: 20,
        vx: 0,
        vy: 0,
        maxSpeedY: 420,
        thrustAccel: 900,
        friction: 0.94,
        glowPhase: 0,
        health: 1,
        invulnTimer: 0,
        hitFlashTimer: 0,
        tilt: 0
    };

    // World
    let time = 0;
    let lastTimestamp = 0;
    let scrollSpeed = 230;
    const baseScrollSpeed = 230;
    let scrollAcceleration = 3.2;
    let score = 0;
    let bestScore = Number(localStorage.getItem('starRunnerBestScore') || 0);
    bestText.textContent = bestScore.toFixed(0);
    let distanceTravelled = 0;

    // Combo & near-miss system
    let combo = 0;
    let comboTimer = 0;
    const comboTimeout = 4.0;
    let nearMissCount = 0;
    let highestCombo = 0;

    // Entities
    const asteroids = [];
    const stars = [];
    const orbs = []; // now includes powerups + evil
    const particles = [];

    // Screen shake
    let shakeTime = 0;
    let shakeIntensity = 0;

    // Input
    const keys = { up: false, down: false, boost: false };

    // Utility
    const randRange = (min, max) => Math.random() * (max - min) + min;
    const clamp = (x, min, max) => (x < min ? min : x > max ? max : x);

    // =========================
    // STATUS EFFECTS (powerups / curses)
    // =========================
    const effects = {
        shield: 0,      // absorbs one asteroid hit while > 0
        magnet: 0,      // pulls good orbs in
        slowmo: 0,      // slows scroll while > 0
        curse: 0        // "evil" effect timer
    };

    // =========================
    // SOUND SYSTEM – Web Audio (upgraded)
    // =========================
    const AudioContext = window.AudioContext || window.webkitAudioContext;
    let audioCtx = null;

    let masterGain = null;
    let musicGain = null;
    let sfxGain = null;
    let limiter = null;

    let muted = false;

    // continuous sounds
    let thrustOsc = null;
    let thrustGain = null;
    let thrustFilter = null;

    function initAudio() {
        if (audioCtx) return;
        audioCtx = new AudioContext();

        masterGain = audioCtx.createGain();
        masterGain.gain.value = 0.9;

        limiter = audioCtx.createDynamicsCompressor();
        limiter.threshold.value = -12;
        limiter.knee.value = 18;
        limiter.ratio.value = 10;
        limiter.attack.value = 0.003;
        limiter.release.value = 0.12;

        musicGain = audioCtx.createGain();
        musicGain.gain.value = 0.22;

        sfxGain = audioCtx.createGain();
        sfxGain.gain.value = 0.55;

        musicGain.connect(masterGain);
        sfxGain.connect(masterGain);
        masterGain.connect(limiter);
        limiter.connect(audioCtx.destination);

        createAmbience();
        createThrustLoop();
        applyMute();
    }

    function applyMute() {
        if (!masterGain) return;
        masterGain.gain.setTargetAtTime(muted ? 0.0001 : 0.9, audioCtx.currentTime, 0.02);
    }

    function createAmbience() {
        const bufferSize = 2 * audioCtx.sampleRate;
        const noiseBuffer = audioCtx.createBuffer(1, bufferSize, audioCtx.sampleRate);
        const output = noiseBuffer.getChannelData(0);
        for (let i = 0; i < bufferSize; i++) output[i] = (Math.random() * 2 - 1) * 0.18;

        const noise = audioCtx.createBufferSource();
        noise.buffer = noiseBuffer;
        noise.loop = true;

        const hp = audioCtx.createBiquadFilter();
        hp.type = 'highpass';
        hp.frequency.value = 120;

        const bp = audioCtx.createBiquadFilter();
        bp.type = 'bandpass';
        bp.frequency.value = 220;
        bp.Q.value = 0.7;

        const amb = audioCtx.createGain();
        amb.gain.value = 0.18;

        const lfo = audioCtx.createOscillator();
        const lfoGain = audioCtx.createGain();
        lfo.frequency.value = 0.045;
        lfoGain.gain.value = 70;
        lfo.connect(lfoGain);
        lfoGain.connect(bp.frequency);

        noise.connect(hp);
        hp.connect(bp);
        bp.connect(amb);
        amb.connect(musicGain);

        noise.start();
        lfo.start();
    }

    function createThrustLoop() {
        thrustOsc = audioCtx.createOscillator();
        thrustOsc.type = 'sawtooth';
        thrustOsc.frequency.value = 90;

        thrustFilter = audioCtx.createBiquadFilter();
        thrustFilter.type = 'lowpass';
        thrustFilter.frequency.value = 420;
        thrustFilter.Q.value = 0.9;

        thrustGain = audioCtx.createGain();
        thrustGain.gain.value = 0.0001;

        thrustOsc.connect(thrustFilter);
        thrustFilter.connect(thrustGain);
        thrustGain.connect(sfxGain);

        thrustOsc.start();
    }

    function setThrustAudio(active, intensity01 = 0.5) {
        if (!audioCtx || !thrustGain) return;
        const t = audioCtx.currentTime;

        const target = active ? (0.05 + 0.10 * intensity01) : 0.0001;
        thrustGain.gain.setTargetAtTime(target, t, 0.03);

        const freq = 80 + 110 * intensity01;
        thrustOsc.frequency.setTargetAtTime(freq, t, 0.04);

        const cut = 320 + 1100 * intensity01;
        thrustFilter.frequency.setTargetAtTime(cut, t, 0.04);
    }

    function playTone({ freq = 440, duration = 0.12, type = 'sine', volume = 0.3, attack = 0.005, decay = 0.12, slide = 0 }) {
        if (!audioCtx) return;
        const osc = audioCtx.createOscillator();
        const g = audioCtx.createGain();
        osc.type = type;

        const t0 = audioCtx.currentTime;
        osc.frequency.setValueAtTime(freq, t0);
        if (slide) osc.frequency.exponentialRampToValueAtTime(Math.max(20, freq + slide), t0 + duration);

        g.gain.setValueAtTime(0.0001, t0);
        g.gain.exponentialRampToValueAtTime(volume, t0 + attack);
        g.gain.exponentialRampToValueAtTime(0.0001, t0 + attack + decay);

        osc.connect(g);
        g.connect(sfxGain);
        osc.start(t0);
        osc.stop(t0 + duration + 0.06);
    }

    function playNoiseHit(strong = false) {
        if (!audioCtx) return;
        const len = Math.floor(audioCtx.sampleRate * (strong ? 0.28 : 0.18));
        const buf = audioCtx.createBuffer(1, len, audioCtx.sampleRate);
        const data = buf.getChannelData(0);
        for (let i = 0; i < len; i++) {
            const env = Math.pow(1 - i / len, strong ? 2.0 : 2.6);
            data[i] = (Math.random() * 2 - 1) * env;
        }
        const src = audioCtx.createBufferSource();
        src.buffer = buf;

        const bp = audioCtx.createBiquadFilter();
        bp.type = 'bandpass';
        bp.frequency.value = strong ? 240 : 340;
        bp.Q.value = 0.8;

        const g = audioCtx.createGain();
        g.gain.value = strong ? 0.8 : 0.55;
        g.gain.exponentialRampToValueAtTime(0.0001, audioCtx.currentTime + (strong ? 0.26 : 0.18));

        src.connect(bp);
        bp.connect(g);
        g.connect(sfxGain);
        src.start();
        src.stop(audioCtx.currentTime + (strong ? 0.30 : 0.22));
    }

    function playJumpSound() {
        playTone({ freq: 260, duration: 0.10, type: 'sawtooth', volume: 0.16, slide: 220 });
    }

    function playCollectSound(intensity = 0) {
        const i = Math.min(intensity, 16);
        playTone({ freq: 520 + i * 18, duration: 0.10, type: 'square', volume: 0.22, slide: 220 });
        setTimeout(() => playTone({ freq: 820 + i * 22, duration: 0.12, type: 'triangle', volume: 0.18, slide: 260 }), 45);
    }

    function playNearMissSound() {
        playTone({ freq: 430, duration: 0.08, type: 'sine', volume: 0.14, slide: 120 });
    }

    function playHitSound(strong = false) {
        playNoiseHit(strong);
        playTone({ freq: strong ? 140 : 190, duration: 0.18, type: 'square', volume: 0.18, slide: -80 });
    }

    function playGameOverSound() {
        playTone({ freq: 380, duration: 0.18, type: 'triangle', volume: 0.22, slide: -220 });
        setTimeout(() => playTone({ freq: 180, duration: 0.28, type: 'square', volume: 0.18, slide: -40 }), 140);
    }

    function playPowerupSound(kind) {
        initAudio();
        if (kind === 'shield') {
            playTone({ freq: 620, duration: 0.10, type: 'triangle', volume: 0.18, slide: 240 });
            setTimeout(() => playTone({ freq: 980, duration: 0.14, type: 'triangle', volume: 0.16, slide: 320 }), 50);
        } else if (kind === 'magnet') {
            playTone({ freq: 520, duration: 0.10, type: 'sine', volume: 0.16, slide: 160 });
            setTimeout(() => playTone({ freq: 720, duration: 0.12, type: 'sine', volume: 0.14, slide: 220 }), 45);
        } else if (kind === 'slowmo') {
            playTone({ freq: 420, duration: 0.16, type: 'triangle', volume: 0.16, slide: -60 });
            setTimeout(() => playTone({ freq: 520, duration: 0.16, type: 'triangle', volume: 0.12, slide: -20 }), 70);
        }
    }

    function playEvilSound() {
        initAudio();
        playTone({ freq: 260, duration: 0.14, type: 'square', volume: 0.18, slide: -120 });
        setTimeout(() => playTone({ freq: 180, duration: 0.18, type: 'square', volume: 0.16, slide: -60 }), 80);
    }

    // =========================
    // STARFIELD / BACKGROUND
    // =========================
    function spawnStars() {
        stars.length = 0;
        const count = Math.floor((canvas.width / (window.devicePixelRatio || 1)) / 14);
        for (let i = 0; i < count; i++) {
            stars.push({
                x: Math.random() * canvas.width,
                y: Math.random() * canvas.height,
                size: Math.random() * 2 + 0.4,
                speed: randRange(20, 90),
                alpha: randRange(0.35, 0.9),
                twinklePhase: Math.random() * Math.PI * 2,
                layer: Math.random() < 0.3 ? 2 : 1
            });
        }
    }

    spawnStars();

    function updateStars(dt) {
        for (const s of stars) {
            s.x -= s.speed * dt * (s.layer === 2 ? 1.3 : 1);
            if (s.x < -4) {
                s.x = canvas.width + randRange(0, 40);
                s.y = Math.random() * canvas.height;
                s.size = Math.random() * 2 + 0.4;
                s.speed = randRange(20, 90);
                s.alpha = randRange(0.35, 0.9);
            }
            s.twinklePhase += dt * randRange(1, 3);
        }
    }

    function drawStars() {
        ctx.save();
        for (const s of stars) {
            const tw = 0.55 + Math.sin(s.twinklePhase) * 0.45;
            ctx.globalAlpha = s.alpha * tw;
            ctx.fillStyle = s.layer === 2 ? '#e5e7eb' : '#9ca3af';
            ctx.fillRect(s.x, s.y, s.size, s.size);
        }
        ctx.restore();
        ctx.globalAlpha = 1;
    }

    // =========================
    // ASTEROIDS
    // =========================
    function spawnAsteroid() {
        const size = randRange(20, 60);
        const gap = player.radius * 4.5;
        const margin = 40;

        let y;
        if (Math.random() < 0.55) y = randRange(margin, canvas.height - margin);
        else y = clamp(randRange(player.y - gap, player.y + gap), margin, canvas.height - margin);

        asteroids.push({
            x: canvas.width + size + 80,
            y,
            radius: size,
            vx: -scrollSpeed * randRange(0.9, 1.25),
            rot: Math.random() * Math.PI * 2,
            rotSpeed: randRange(-2.0, 2.0),
            roughness: randRange(0.2, 0.6),
            alpha: randRange(0.6, 0.9),
            nearMissGiven: false
        });
    }

    // =========================
    // ORBS (good, powerups, evil)
    // =========================
    const ORB = {
        GOLD: 'gold',       // score + heal (existing)
        SHIELD: 'shield',   // one free hit
        MAGNET: 'magnet',   // pull gold orbs for a while
        SLOWMO: 'slowmo',   // slow scroll briefly
        EVIL: 'evil'        // makes game harder briefly
    };

    function spawnOrb(type = ORB.GOLD) {
        const margin = 35;

        const base = {
            x: canvas.width + 80,
            y: randRange(margin, canvas.height - margin),
            vx: -scrollSpeed * 1.05,
            phase: Math.random() * Math.PI * 2,
            age: 0,
            type
        };

        if (type === ORB.GOLD) {
            base.radius = 10;
        } else if (type === ORB.SHIELD) {
            base.radius = 12;
        } else if (type === ORB.MAGNET) {
            base.radius = 12;
        } else if (type === ORB.SLOWMO) {
            base.radius = 12;
        } else if (type === ORB.EVIL) {
            base.radius = 12;
        }

        orbs.push(base);
    }

    function pickOrbType(speedMultiplier) {
        // More gold than anything else. Evil rises with speed.
        const evilChance = clamp(0.04 + (speedMultiplier - 1) * 0.03, 0.04, 0.18);
        const powerChance = clamp(0.12 - (speedMultiplier - 1) * 0.02, 0.06, 0.12); // a bit rarer later

        const r = Math.random();
        if (r < evilChance) return ORB.EVIL;

        const r2 = Math.random();
        if (r2 < powerChance) {
            const p = Math.random();
            if (p < 0.4) return ORB.SHIELD;
            if (p < 0.75) return ORB.MAGNET;
            return ORB.SLOWMO;
        }

        return ORB.GOLD;
    }

    function drawOrb(o) {
        const { x, y, phase, type } = o;
        const wobble = Math.sin(phase + time * 6) * 2;
        const r = o.radius + wobble * 0.2;

        ctx.save();

        // Evil pulsing ring
        if (type === ORB.EVIL) {
            const pulse = 0.6 + 0.4 * Math.sin(time * 7 + phase);
            ctx.globalAlpha = 0.9;
            ctx.beginPath();
            ctx.arc(x, y, r + 8 + pulse * 3, 0, Math.PI * 2);
            ctx.strokeStyle = `rgba(244,63,94,${0.35 + pulse * 0.25})`;
            ctx.lineWidth = 2;
            ctx.stroke();
        }

        // Core
        ctx.beginPath();
        ctx.arc(x, y, r, 0, Math.PI * 2);

        let grad;

        if (type === ORB.GOLD) {
            grad = ctx.createRadialGradient(x - r * 0.4, y - r * 0.4, r * 0.1, x, y, r);
            grad.addColorStop(0, '#fef9c3');
            grad.addColorStop(0.35, '#fde68a');
            grad.addColorStop(1, '#facc15');
            ctx.shadowColor = 'rgba(252,211,77,0.85)';
        } else if (type === ORB.SHIELD) {
            grad = ctx.createRadialGradient(x - r * 0.4, y - r * 0.4, r * 0.1, x, y, r);
            grad.addColorStop(0, '#e0f2fe');
            grad.addColorStop(0.45, '#60a5fa');
            grad.addColorStop(1, '#1d4ed8');
            ctx.shadowColor = 'rgba(96,165,250,0.9)';
        } else if (type === ORB.MAGNET) {
            grad = ctx.createRadialGradient(x - r * 0.4, y - r * 0.4, r * 0.1, x, y, r);
            grad.addColorStop(0, '#dcfce7');
            grad.addColorStop(0.45, '#34d399');
            grad.addColorStop(1, '#047857');
            ctx.shadowColor = 'rgba(52,211,153,0.9)';
        } else if (type === ORB.SLOWMO) {
            grad = ctx.createRadialGradient(x - r * 0.4, y - r * 0.4, r * 0.1, x, y, r);
            grad.addColorStop(0, '#ede9fe');
            grad.addColorStop(0.45, '#a78bfa');
            grad.addColorStop(1, '#6d28d9');
            ctx.shadowColor = 'rgba(167,139,250,0.9)';
        } else {
            // EVIL
            grad = ctx.createRadialGradient(x - r * 0.4, y - r * 0.4, r * 0.1, x, y, r);
            grad.addColorStop(0, '#fee2e2');
            grad.addColorStop(0.45, '#fb7185');
            grad.addColorStop(1, '#9f1239');
            ctx.shadowColor = 'rgba(244,63,94,0.9)';
        }

        ctx.fillStyle = grad;
        ctx.shadowBlur = 18;
        ctx.fill();

        // Outline ring
        ctx.beginPath();
        ctx.arc(x, y, r + 5, 0, Math.PI * 2);
        if (type === ORB.GOLD) ctx.strokeStyle = 'rgba(250, 204, 21, 0.6)';
        else if (type === ORB.SHIELD) ctx.strokeStyle = 'rgba(147,197,253,0.6)';
        else if (type === ORB.MAGNET) ctx.strokeStyle = 'rgba(110,231,183,0.6)';
        else if (type === ORB.SLOWMO) ctx.strokeStyle = 'rgba(196,181,253,0.6)';
        else ctx.strokeStyle = 'rgba(244,63,94,0.6)';

        ctx.lineWidth = 2;
        ctx.stroke();

        // Simple icon
        ctx.globalAlpha = 0.85;
        ctx.fillStyle = 'rgba(255,255,255,0.8)';
        ctx.font = '12px system-ui, sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        if (type === ORB.SHIELD) ctx.fillText('S', x, y);
        else if (type === ORB.MAGNET) ctx.fillText('M', x, y);
        else if (type === ORB.SLOWMO) ctx.fillText('⏱', x, y);
        else if (type === ORB.EVIL) ctx.fillText('!', x, y);

        ctx.restore();
        ctx.globalAlpha = 1;
    }

    // =========================
    // PARTICLES
    // =========================
    function spawnParticles(x, y, color, count, speedRange = [40, 220], lifeRange = [0.3, 0.8]) {
        for (let i = 0; i < count; i++) {
            const angle = Math.random() * Math.PI * 2;
            const speed = randRange(speedRange[0], speedRange[1]);
            particles.push({
                x,
                y,
                vx: Math.cos(angle) * speed,
                vy: Math.sin(angle) * speed,
                life: randRange(lifeRange[0], lifeRange[1]),
                age: 0,
                color,
                size: randRange(2, 5)
            });
        }
    }

    function updateParticles(dt) {
        for (let i = particles.length - 1; i >= 0; i--) {
            const p = particles[i];
            p.age += dt;
            p.x += p.vx * dt;
            p.y += p.vy * dt;
            p.vx *= 0.96;
            p.vy *= 0.96;
            if (p.age >= p.life) particles.splice(i, 1);
        }
    }

    function drawParticles() {
        ctx.save();
        for (const p of particles) {
            const t = p.age / p.life;
            ctx.globalAlpha = 1 - t;
            ctx.fillStyle = p.color;
            ctx.beginPath();
            ctx.arc(p.x, p.y, p.size * (1 - t * 0.5), 0, Math.PI * 2);
            ctx.fill();
        }
        ctx.restore();
        ctx.globalAlpha = 1;
    }

    // =========================
    // PLAYER
    // =========================
    function resetPlayer() {
        player.y = (canvas.height / (window.devicePixelRatio || 1)) * 0.5;
        player.vx = 0;
        player.vy = 0;
        player.health = 1;
        player.invulnTimer = 0;
        player.hitFlashTimer = 0;
        player.tilt = 0;
    }

    function updatePlayer(dt) {
        const accel = player.thrustAccel;
        const curseFactor = effects.curse > 0 ? 0.78 : 1; // evil orb reduces control

        if (keys.up) player.vy -= accel * curseFactor * dt;
        else if (keys.down) player.vy += accel * curseFactor * dt;
        else player.vy *= player.friction;

        if (keys.boost) player.vy += (player.vy < 0 ? -1 : 1) * accel * 0.5 * curseFactor * dt;

        player.vy = clamp(player.vy, -player.maxSpeedY, player.maxSpeedY);
        player.y += player.vy * dt;

        const margin = 20 + player.radius;
        player.y = clamp(player.y, margin, (canvas.height / (window.devicePixelRatio || 1)) - margin);

        if (player.invulnTimer > 0) player.invulnTimer -= dt;
        if (player.hitFlashTimer > 0) player.hitFlashTimer -= dt;
        player.glowPhase += dt * 4;

        const targetTilt = clamp(player.vy / player.maxSpeedY, -1, 1) * 0.55;
        player.tilt += (targetTilt - player.tilt) * (1 - Math.pow(0.001, dt));
    }

    function drawPlayer() {
        const { x, y, radius } = player;

        ctx.save();
        ctx.translate(x, y);
        ctx.rotate(player.tilt);
        ctx.translate(-x, -y);

        // Thruster trail
        ctx.save();
        const tailLen = 28 + Math.abs(player.vy) * 0.06;
        const tailWidth = radius * 0.85;
        ctx.beginPath();
        ctx.moveTo(x - radius * 1.1, y - tailWidth * 0.35);
        ctx.lineTo(x - radius * 2.4 - tailLen, y);
        ctx.lineTo(x - radius * 1.1, y + tailWidth * 0.35);
        const thrusterGradient = ctx.createLinearGradient(
            x - radius * 2.4 - tailLen,
            y,
            x - radius * 0.8,
            y
        );
        thrusterGradient.addColorStop(0, 'rgba(56,189,248,0)');
        thrusterGradient.addColorStop(0.35, 'rgba(59,130,246,0.6)');
        thrusterGradient.addColorStop(1, 'rgba(191,219,254,0.95)');
        ctx.fillStyle = thrusterGradient;
        ctx.fill();
        ctx.restore();

        // Ship body
        ctx.save();
        const glow = 0.55 + Math.sin(player.glowPhase) * 0.15;
        ctx.shadowColor = `rgba(129,140,248,${0.7 * glow})`;
        ctx.shadowBlur = 22 * glow;

        if (player.invulnTimer > 0) {
            const blink = Math.sin(player.invulnTimer * 40) > 0 ? 1 : 0.2;
            ctx.globalAlpha = blink;
        }

        // Outer shell
        ctx.beginPath();
        ctx.arc(x, y, radius, 0, Math.PI * 2);
        const shellGrad = ctx.createRadialGradient(
            x - radius * 0.4,
            y - radius * 0.4,
            radius * 0.1,
            x,
            y,
            radius
        );
        shellGrad.addColorStop(0, '#e0f2fe');
        shellGrad.addColorStop(0.4, '#c7d2fe');
        shellGrad.addColorStop(1, '#4f46e5');
        ctx.fillStyle = shellGrad;
        ctx.fill();

        // Inner core
        ctx.beginPath();
        ctx.arc(x + radius * 0.2, y - radius * 0.2, radius * 0.55, 0, Math.PI * 2);
        const coreGrad = ctx.createRadialGradient(
            x + radius * 0.2,
            y - radius * 0.35,
            radius * 0.1,
            x + radius * 0.1,
            y - radius * 0.1,
            radius * 0.6
        );
        coreGrad.addColorStop(0, '#f9fafb');
        coreGrad.addColorStop(0.4, '#c4b5fd');
        coreGrad.addColorStop(1, '#6366f1');
        ctx.fillStyle = coreGrad;
        ctx.fill();

        // Front highlight
        ctx.beginPath();
        ctx.ellipse(
            x + radius * 0.6,
            y - radius * 0.2,
            radius * 0.4,
            radius * 0.22,
            0,
            0,
            Math.PI * 2
        );
        ctx.fillStyle = 'rgba(248,250,252,0.7)';
        ctx.fill();

        // Shield ring
        if (effects.shield > 0) {
            const pulse = 0.6 + 0.4 * Math.sin(time * 8);
            ctx.beginPath();
            ctx.arc(x, y, radius + 8 + pulse * 2, 0, Math.PI * 2);
            ctx.strokeStyle = `rgba(147,197,253,${0.35 + pulse * 0.25})`;
            ctx.lineWidth = 2;
            ctx.stroke();
        }

        // Hit flash overlay
        if (player.hitFlashTimer > 0) {
            const t = player.hitFlashTimer / 0.2;
            ctx.fillStyle = `rgba(248,113,113,${0.6 * t})`;
            ctx.beginPath();
            ctx.arc(x, y, radius * 1.1, 0, Math.PI * 2);
            ctx.fill();
        }

        ctx.restore();
        ctx.restore();
        ctx.globalAlpha = 1;
    }

    // =========================
    // DRAW ASTEROIDS
    // =========================
    function drawAsteroid(a) {
        const { x, y, radius, rot, roughness, alpha } = a;
        const points = 12;
        ctx.save();
        ctx.translate(x, y);
        ctx.rotate(rot);
        ctx.beginPath();
        for (let i = 0; i < points; i++) {
            const angle = (i / points) * Math.PI * 2;
            const r = radius * (0.75 + roughness * Math.sin(i * 1.83 + a.rot * 1.1));
            const px = Math.cos(angle) * r;
            const py = Math.sin(angle) * r;
            if (i === 0) ctx.moveTo(px, py);
            else ctx.lineTo(px, py);
        }
        ctx.closePath();

        const grad = ctx.createRadialGradient(
            -radius * 0.3,
            -radius * 0.3,
            radius * 0.2,
            0,
            0,
            radius
        );
        grad.addColorStop(0, `rgba(254,226,226,${0.6 * alpha})`);
        grad.addColorStop(0.4, `rgba(248,113,113,${alpha})`);
        grad.addColorStop(1, `rgba(127,29,29,${alpha})`);
        ctx.fillStyle = grad;
        ctx.shadowColor = 'rgba(248,113,113,0.65)';
        ctx.shadowBlur = 20;
        ctx.fill();
        ctx.restore();
    }

    // =========================
    // COLLISIONS & ORB EFFECTS
    // =========================
    function circleCollision(ax, ay, ar, bx, by, br) {
        const dx = ax - bx;
        const dy = ay - by;
        const r = ar + br;
        return dx * dx + dy * dy <= r * r;
    }

    function activatePowerup(kind) {
        if (kind === ORB.SHIELD) effects.shield = Math.max(effects.shield, 8);
        else if (kind === ORB.MAGNET) effects.magnet = Math.max(effects.magnet, 10);
        else if (kind === ORB.SLOWMO) effects.slowmo = Math.max(effects.slowmo, 3.5);
        playPowerupSound(kind);
    }

    function activateEvil() {
        effects.curse = Math.max(effects.curse, 6.0);
        shakeTime = 0.18;
        shakeIntensity = 10;
        playEvilSound();
        spawnParticles(player.x, player.y, 'rgba(244,63,94,0.85)', 22, [60, 220], [0.25, 0.6]);
    }

    function handleCollisions() {
        // Asteroids collision + near miss
        for (const a of asteroids) {
            const dx = player.x - a.x;
            const dy = player.y - a.y;
            const dist = Math.sqrt(dx * dx + dy * dy);

            // Actual hit
            if (dist <= (player.radius * 0.8 + a.radius * 0.85)) {
                if (effects.shield > 0) {
                    // shield absorbs one hit
                    effects.shield = 0;
                    a.nearMissGiven = true;
                    shakeTime = 0.18;
                    shakeIntensity = 10;
                    spawnParticles(player.x, player.y, 'rgba(147,197,253,0.85)', 34, [60, 280], [0.25, 0.8]);
                    playTone({ freq: 540, duration: 0.10, type: 'triangle', volume: 0.16, slide: -220 });
                } else if (player.invulnTimer <= 0) {
                    player.health -= 0.34;
                    player.health = Math.max(0, player.health);
                    player.invulnTimer = 1.0;
                    player.hitFlashTimer = 0.2;
                    combo = 0;
                    comboTimer = 0;
                    shakeTime = 0.3;
                    shakeIntensity = 12;
                    spawnParticles(player.x, player.y, 'rgba(248,113,113,0.9)', 50, [80, 320], [0.4, 1.0]);
                    playHitSound(player.health <= 0);
                    if (player.health <= 0) setGameOver();
                }
            } else {
                // Near miss
                const nearMissRadius = player.radius * 1.3 + a.radius;
                if (!a.nearMissGiven && dist < nearMissRadius && dist > a.radius) {
                    a.nearMissGiven = true;
                    nearMissCount++;
                    combo++;
                    comboTimer = comboTimeout;
                    highestCombo = Math.max(highestCombo, combo);

                    score += 5 * combo;

                    shakeTime = 0.12;
                    shakeIntensity = Math.min(6 + combo * 0.3, 10);
                    spawnParticles(player.x, player.y, 'rgba(56,189,248,0.7)', 16, [40, 140], [0.25, 0.6]);
                    playNearMissSound();
                }
            }
        }

        // Orbs
        for (let i = orbs.length - 1; i >= 0; i--) {
            const o = orbs[i];
            const hit = circleCollision(player.x, player.y, player.radius * 0.9, o.x, o.y, o.radius);
            if (!hit) continue;

            if (o.type === ORB.GOLD) {
                combo++;
                comboTimer = comboTimeout;
                highestCombo = Math.max(highestCombo, combo);

                const orbBase = 25;
                const orbScore = orbBase * (1 + combo * 0.1);
                score += orbScore;

                spawnParticles(o.x, o.y, 'rgba(252,211,77,0.9)', 26, [40, 200], [0.3, 0.9]);
                playCollectSound(Math.min(combo, 15));

                player.health = clamp(player.health + 0.07, 0, 1);
                player.invulnTimer = Math.min(player.invulnTimer + 0.2, 1.1);
            } else if (o.type === ORB.EVIL) {
                // evil: reduce control + spawn more hazards while active
                activateEvil();
            } else {
                activatePowerup(o.type);
            }

            orbs.splice(i, 1);
        }
    }

    // =========================
    // GAME LOOP & LOGIC
    // =========================
    let asteroidSpawnTimer = 0;
    let orbSpawnTimer = 0;

    function resetGame() {
        scrollSpeed = baseScrollSpeed;
        score = 0;
        distanceTravelled = 0;
        time = 0;
        asteroids.length = 0;
        orbs.length = 0;
        particles.length = 0;
        asteroidSpawnTimer = 0;
        orbSpawnTimer = 0.8;
        combo = 0;
        comboTimer = 0;
        nearMissCount = 0;
        highestCombo = 0;
        shakeTime = 0;
        shakeIntensity = 0;

        effects.shield = 0;
        effects.magnet = 0;
        effects.slowmo = 0;
        effects.curse = 0;

        resetPlayer();
        spawnStars();

        healthInner.style.width = '100%';
        scoreText.textContent = '0';
        speedText.textContent = '1.0x';
        if (comboText) comboText.textContent = '0';
    }

    function setGameOver() {
        gameState = STATE.GAME_OVER;
        setThrustAudio(false, 0);
        playGameOverSound();

        if (score > bestScore) {
            bestScore = score;
            localStorage.setItem('starRunnerBestScore', bestScore.toFixed(0));
        }

        finalScoreText.textContent = `Score: ${score.toFixed(0)} • Best: ${bestScore.toFixed(0)}`;
        gameOverStats.innerHTML = `
            Distance travelled: ${distanceTravelled.toFixed(0)} units<br>
            Peak speed: ${(scrollSpeed / baseScrollSpeed).toFixed(1)}x<br>
            Near misses: ${nearMissCount}<br>
            Highest combo: ${highestCombo}
        `;

        gameOverScreen.classList.remove('hidden');
    }

    function update(dt) {
        if (gameState !== STATE.RUNNING) return;

        time += dt;

        // effect timers
        effects.shield = Math.max(0, effects.shield - dt);
        effects.magnet = Math.max(0, effects.magnet - dt);
        effects.slowmo = Math.max(0, effects.slowmo - dt);
        effects.curse = Math.max(0, effects.curse - dt);

        // Slowmo affects scroll & difficulty pacing
        const slowmoFactor = effects.slowmo > 0 ? 0.72 : 1.0;

        distanceTravelled += scrollSpeed * dt;

        const speedMultiplier = scrollSpeed / baseScrollSpeed;

        scrollAcceleration = 2.6 + speedMultiplier * 0.8;
        scrollSpeed += scrollAcceleration * dt * slowmoFactor;

        // Combo decay
        if (combo > 0) {
            comboTimer -= dt;
            if (comboTimer <= 0) combo = 0;
        }

        // Spawn asteroids
        asteroidSpawnTimer -= dt;
        const baseAsteroidInterval = 1.3;
        const minInterval = 0.5;
        let asteroidInterval = Math.max(minInterval, baseAsteroidInterval - (speedMultiplier - 1) * 0.4);

        // Evil orb makes it harder: more frequent asteroids
        if (effects.curse > 0) asteroidInterval *= 0.78;

        if (asteroidSpawnTimer <= 0) {
            spawnAsteroid();

            const extraChance = clamp(speedMultiplier * 0.06, 0, 0.4) + (effects.curse > 0 ? 0.18 : 0);
            if (Math.random() < extraChance) setTimeout(() => spawnAsteroid(), 120);

            asteroidSpawnTimer = asteroidInterval * randRange(0.75, 1.25);
        }

        // Spawn orbs (more overall)
        orbSpawnTimer -= dt;
        if (orbSpawnTimer <= 0) {
            const type = pickOrbType(speedMultiplier);
            spawnOrb(type);

            // Extra gold orb sometimes, for “more orbs”
            if (Math.random() < 0.22) spawnOrb(ORB.GOLD);

            orbSpawnTimer = randRange(1.0, 2.3) / (0.7 + speedMultiplier * 0.35);
        }

        // Update entities
        updatePlayer(dt);
        updateStars(dt);
        updateParticles(dt);

        // Magnet pulls GOLD orbs
        if (effects.magnet > 0) {
            for (const o of orbs) {
                if (o.type !== ORB.GOLD) continue;
                const dx = player.x - o.x;
                const dy = player.y - o.y;
                const d2 = dx * dx + dy * dy;
                const range = 240;
                if (d2 < range * range) {
                    const d = Math.max(40, Math.sqrt(d2));
                    const pull = (1 - d / range) * 520; // px/s^2
                    o.vx += (dx / d) * pull * dt;
                    // slight y pull too (orb "homes" in)
                    o.y += (dy / d) * 220 * dt;
                }
            }
        }

        // thrust audio
        const thrusting = keys.up || keys.down || keys.boost;
        const intensity = clamp(Math.abs(player.vy) / player.maxSpeedY, 0, 1);
        setThrustAudio(thrusting, intensity);

        for (let i = asteroids.length - 1; i >= 0; i--) {
            const a = asteroids[i];
            a.x += a.vx * dt;
            a.rot += a.rotSpeed * dt;
            if (a.x < -a.radius - 120) asteroids.splice(i, 1);
        }

        for (let i = orbs.length - 1; i >= 0; i--) {
            const o = orbs[i];
            o.age += dt;
            o.x += o.vx * dt;
            o.phase += dt * 3;

            // evil orbs drift more unpredictably
            const wobble = o.type === ORB.EVIL ? 18 : 12;
            o.y += Math.sin(o.phase * 2) * wobble * dt;

            if (o.x < -o.radius - 60) orbs.splice(i, 1);
        }

        // Base score
        const comboMultiplier = 1 + combo * 0.05;
        score += scrollSpeed * dt * 0.035 * comboMultiplier;

        scoreText.textContent = score.toFixed(0);
        bestText.textContent = bestScore.toFixed(0);
        speedText.textContent = `${speedMultiplier.toFixed(1)}x`;
        if (comboText) comboText.textContent = combo.toFixed(0);

        healthInner.style.width = `${player.health * 100}%`;

        handleCollisions();

        // Screen shake update
        if (shakeTime > 0) {
            shakeTime -= dt;
            if (shakeTime <= 0) {
                shakeTime = 0;
                shakeIntensity = 0;
            }
        }
    }

    function render() {
        const w = window.innerWidth;
        const h = window.innerHeight;

        ctx.clearRect(0, 0, w, h);

        ctx.save();
        if (shakeTime > 0) {
            const s = shakeIntensity * (shakeTime / 0.3);
            ctx.translate((Math.random() - 0.5) * s, (Math.random() - 0.5) * s);
        }

        const speedMultiplier = scrollSpeed / baseScrollSpeed;
        const tint = clamp((speedMultiplier - 1) * 0.15, 0, 0.35);

        // Evil orb effect: slightly redder background while cursed
        const evilTint = effects.curse > 0 ? 0.25 : 0;
        canvas.style.background =
            `radial-gradient(circle at 50% 0%, rgba(${40 + 80 * tint + 80 * evilTint}, ${61 - 18 * evilTint}, ${103 + 50 * tint - 30 * evilTint}, 1) 0, #050811 55%)`;

        drawStars();
        drawParticles();

        for (const o of orbs) drawOrb(o);
        for (const a of asteroids) drawAsteroid(a);
        drawPlayer();

        ctx.restore();
    }

    function loop(timestamp) {
        if (!lastTimestamp) lastTimestamp = timestamp;
        const dt = Math.min((timestamp - lastTimestamp) / 1000, 0.035);
        lastTimestamp = timestamp;

        if (gameState === STATE.RUNNING) update(dt);
        render();
        requestAnimationFrame(loop);
    }

    requestAnimationFrame(loop);

    // =========================
    // INPUT & START / RESTART
    // =========================
    function onKeyDown(e) {
        if (e.repeat) return;

        if (e.code === 'KeyW' || e.code === 'ArrowUp') {
            if (!keys.up && gameState === STATE.RUNNING) playJumpSound();
            keys.up = true;
        }
        if (e.code === 'KeyS' || e.code === 'ArrowDown') keys.down = true;

        if (e.code === 'Space') {
            keys.boost = true;
            if (gameState === STATE.RUNNING) playJumpSound();
        }

        if (e.code === 'KeyP' || e.code === 'Escape') {
            if (gameState === STATE.RUNNING) {
                gameState = STATE.PAUSED;
                pauseScreen.classList.remove('hidden');
                setThrustAudio(false, 0);
            } else if (gameState === STATE.PAUSED) {
                gameState = STATE.RUNNING;
                pauseScreen.classList.add('hidden');
            }
        }
    }

    function onKeyUp(e) {
        if (e.code === 'KeyW' || e.code === 'ArrowUp') keys.up = false;
        if (e.code === 'KeyS' || e.code === 'ArrowDown') keys.down = false;
        if (e.code === 'Space') keys.boost = false;
    }

    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);

    function startRun() {
        initAudio();
        resetGame();

        titleScreen.classList.add('hidden');
        gameOverScreen.classList.add('hidden');
        pauseScreen.classList.add('hidden');
        gameState = STATE.RUNNING;
    }

    startBtn.addEventListener('click', startRun);
    restartBtn.addEventListener('click', startRun);

    if (muteBtn) {
        muteBtn.addEventListener('click', () => {
            initAudio();
            muted = !muted;
            applyMute();
            muteBtn.textContent = `Sound: ${muted ? 'Off' : 'On'}`;
        });
        muteBtn.textContent = `Sound: ${muted ? 'Off' : 'On'}`;
    }

    titleStats.innerHTML = `
        Best score: ${bestScore.toFixed(0)}<br>
        Gold orbs build combo. Power orbs: Shield (S), Magnet (M), Slowmo (⏱).<br>
        Evil orbs (!) curse you: weaker control + more asteroids for a bit.
    `;
})();