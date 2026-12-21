// main.js - Game loop, state management, and integration
import * as THREE from 'three';
import { LevelManager } from './levels.js';
import { Player } from './player.js';
import { Flashlight } from './flashlight.js';
import { NewtManager } from './newts.js';
import { CarManager } from './cars.js';
import { AudioManager } from './audio.js';
import { UIManager } from './ui.js';
import { getChapter } from './chapters.js';
import { LeaderboardManager } from './leaderboard.js';
import { PredatorManager } from './predators.js';
import { resolveGraphicsProfile } from './quality.js';
import { computeResponsiveFov } from './mobileControls.js';

class Game {
    constructor() {
        // Game state
        this.state = 'menu'; // menu, loading, briefing, playing, paused, attacked, gameover
        this.isMobile = false;
        this.isVisibilityPaused = false;

        // Level tracking
        this.currentLevel = 1;
        this.levelScore = 0; // Score within current level
        this.totalScore = 0; // Total across levels
        this.newtsForNextLevel = getChapter(this.currentLevel).goal;

        // Timing
        this.clock = null;
        this.elapsedTime = 0;
        this.lastTime = 0;

        // Adaptive rendering starts at full fidelity and only steps down after
        // sustained slow frames. Hysteresis prevents visible quality thrashing.
        this.qualityLevel = 3;
        this.resolutionScale = 1;
        this.frameTimeAverage = 1000 / 60;
        this.qualitySampleFrames = 0;
        this.lastQualityChange = 0;
        this.cameraBobOffset = 0;
        this.cameraEffectTime = 0;

        // High score
        this.highScore = parseInt(localStorage.getItem('newtRescueHighScore')) || 0;

        // Car engine sounds
        this.carEngineSounds = new Map();

        // Initialize systems
        this.initSystems();
        this.setupEventListeners();

        // Expose handle for debugging/profiling
        window.__game = this;

        // Start render loop
        this.animate();
    }

    initSystems() {
        // Create UI first to detect mobile
        this.ui = new UIManager();
        this.isMobile = this.ui.getIsMobile();

        // Desktop and packaged Android builds start on the full detail preset.
        // Android APK assets are local, so raise texture resolution as well.
        this.graphicsProfile = resolveGraphicsProfile({
            isMobile: this.isMobile,
            isNative: window.Capacitor?.isNativePlatform?.() === true,
            userAgent: navigator.userAgent,
            search: window.location.search
        });
        this.highDetail = this.graphicsProfile.highDetail;

        // Create scene renderer and camera first
        this.scene = new THREE.Scene();
        this.baseFov = 75;
        this.camera = new THREE.PerspectiveCamera(
            computeResponsiveFov(window.innerWidth, window.innerHeight, this.baseFov),
            window.innerWidth / window.innerHeight,
            0.25,
            600
        );
        this.camera.rotation.order = 'YXZ';
        this.camera.up.set(0, 1, 0);
        this.camera.position.set(0, 1.7, 0);

        this.renderer = new THREE.WebGLRenderer({
            antialias: this.graphicsProfile.antialias,
            powerPreference: 'high-performance',
            precision: 'highp',
            alpha: false,
            stencil: false,
            depth: true
        });
        this.renderer.setSize(window.innerWidth, window.innerHeight);
        this.maxPixelRatio = this.graphicsProfile.maxPixelRatio;
        this.qualityLevel = this.graphicsProfile.qualityLevel;
        this.renderer.setPixelRatio(this.getTargetPixelRatio());
        this.renderer.shadowMap.enabled = this.graphicsProfile.shadows;
        this.renderer.shadowMap.type = THREE.PCFShadowMap;
        this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
        this.renderer.toneMappingExposure = 1.4;
        this.renderer.outputColorSpace = THREE.SRGBColorSpace;

        // Create level manager
        this.levelManager = new LevelManager(this.scene, this.camera, this.renderer, this.isMobile, {
            highDetail: this.highDetail,
            textureScale: this.graphicsProfile.textureScale
        });

        // Set density before level construction allocates the scenery.
        this.levelManager.setQualityLevel(this.qualityLevel);
        const levelData = this.levelManager.loadLevel(1);
        this.roadCurve = levelData.roadCurve;
        this.roadBounds = levelData.roadBounds;

        // Create player with mobile flag
        this.player = new Player(
            this.camera,
            this.scene,
            this.roadBounds,
            this.isMobile
        );

        // Create flashlight (full shadows and volumetric cone on high detail)
        this.flashlight = new Flashlight(
            this.camera,
            this.scene,
            this.isMobile,
            this.highDetail
        );

        // Create managers
        this.newtManager = new NewtManager(
            this.scene,
            this.flashlight,
            this.roadCurve,
            !this.highDetail
        );
        this.newtManager.prewarmPool(15);

        this.carManager = new CarManager(this.scene, this.roadCurve, {
            isLowEnd: !this.highDetail,
            // Per-car SpotLights change the global light count and trigger
            // expensive shader recompiles as traffic spawns. Emissive meshes
            // and the shared glow cloud retain the visible headlight effect.
            enableDynamicLights: false
        });
        this.audioManager = new AudioManager();
        this.leaderboard = new LeaderboardManager();
        this.predatorManager = new PredatorManager(
            this.scene, this.camera, (x, z) => this.roadCurve.heightAt(x, z),
            [this.flashlight.spotlight, this.flashlight.outerGlow, this.flashlight.fillLight]
        );
        this.predatorManager.prewarmPool();

        this.applyQualitySettings();

        // Setup flashlight toggle callbacks
        this.setupFlashlightToggle();

        // Show start screen
        this.ui.showStartScreen();

        // Append renderer to container
        document.getElementById('game-container').appendChild(this.renderer.domElement);

        window.addEventListener('resize', () => this.onWindowResize());
        window.addEventListener('orientationchange', () => {
            this.player.resetTouchState();
            this.onWindowResize();
            requestAnimationFrame(() => this.onWindowResize());
        });
        if (window.visualViewport) {
            window.visualViewport.addEventListener('resize', () => this.onWindowResize());
        }
    }

    updateCameraProjection() {
        const width = window.innerWidth;
        const height = window.innerHeight;
        if (!width || !height) return;
        this.camera.aspect = width / height;
        this.camera.fov = computeResponsiveFov(width, height, this.baseFov);
        this.camera.updateProjectionMatrix();
    }

    onWindowResize() {
        // Split-screen resizing may change the layout without orientationchange.
        if (this.isMobile && (this.camera.aspect < 1) !== (window.innerWidth < window.innerHeight)) {
            this.player.resetTouchState();
        }
        this.updateCameraProjection();
        this.renderer.setSize(window.innerWidth, window.innerHeight);
        this.updatePixelRatio();
    }

    getTargetPixelRatio() {
        return Math.min(window.devicePixelRatio || 1, this.maxPixelRatio) * this.resolutionScale;
    }

    updatePixelRatio() {
        const ratio = this.getTargetPixelRatio();
        if (ratio !== this.renderer.getPixelRatio()) this.renderer.setPixelRatio(ratio);
    }

    applyQualitySettings() {
        this.levelManager.setQualityLevel(this.qualityLevel);
        this.flashlight.setQualityLevel(this.qualityLevel);
        this.newtManager.setQualityLevel(this.qualityLevel);
        this.carManager.setQualityLevel(this.qualityLevel);
        this.updatePixelRatio();
    }

    updateAdaptiveQuality(frameTimeMs, nowMs) {
        if (this.state !== 'playing') return;

        this.frameTimeAverage = this.frameTimeAverage * 0.95 + frameTimeMs * 0.05;
        this.qualitySampleFrames++;

        const reducing = this.frameTimeAverage > 26;
        const fastResponse = reducing && this.isMobile;
        if (this.qualitySampleFrames < (fastResponse ? 30 : 120) ||
            nowMs - this.lastQualityChange < (fastResponse ? 1500 : 4000)) return;

        let changed = false;
        if (reducing) {
            if (this.resolutionScale > 0.75) {
                this.resolutionScale = Math.max(0.75, this.resolutionScale - 0.125);
                changed = true;
            } else if (this.qualityLevel > 1) {
                this.qualityLevel--;
                changed = true;
            }
        } else if (this.frameTimeAverage < 18.5) {
            if (this.resolutionScale < 1) {
                this.resolutionScale = Math.min(1, this.resolutionScale + 0.125);
                changed = true;
            } else if (this.qualityLevel < this.graphicsProfile.qualityLevel) {
                this.qualityLevel++;
                changed = true;
            }
        }

        this.qualitySampleFrames = 0;
        if (changed) {
            this.lastQualityChange = nowMs;
            this.applyQualitySettings();
        }
    }

    setupFlashlightToggle() {
        this.player.setFlashlightToggleCallback(() => this.toggleFlashlight());
        this.ui.onFlashlightToggle(() => this.toggleFlashlight());
        this.ui.onQuickTurn(() => {
            if (this.state !== 'playing') return;
            if (this.player.triggerQuickTurn()) {
                this.ui.hapticQuickTurn();
            }
        });
    }

    toggleFlashlight() {
        if (this.state !== 'playing') return;

        const isOn = this.flashlight.toggle();

        this.ui.updateFlashlightButton(isOn);

        if (this.isMobile) {
            this.ui.hapticMedium();
        }
    }

    setupEventListeners() {
        // Start button - now shows video first
        this.ui.onStartClick(() => this.showIntroVideo());

        // Video complete callback
        this.ui.onVideoComplete(() => this.startGameWithLoading());

        // Click to start callback
        this.ui.onClickToStart(() => this.finalizeGameStart());

        // Restart button
        this.ui.onRestartClick(() => this.restartGame());

        // Leaderboard buttons
        this.ui.onViewLeaderboard(() => this.showLeaderboard());
        this.ui.onCloseLeaderboard(() => this.ui.hideLeaderboard());
        this.ui.onSubmitScore(() => this.submitScore());

        if (this.isMobile) {
            this.ui.onPause = () => this.pauseGame();
            this.ui.resumeButton.addEventListener('click', () => this.resumeGame());
        } else {
            this.ui.resumeButton.addEventListener('click', () => this.requestMouseControl());
            document.addEventListener('pointerlockerror', () => this.pauseForMouse(true));
            document.addEventListener('pointerlockchange', () => {
                if (!this.player.isLocked()) {
                    this.pauseForMouse();
                } else {
                    this.resumeGame();
                }
            });
            window.addEventListener('gamepaddisconnected', () => this.pauseForMouse());
        }

        document.addEventListener('visibilitychange', () => {
            this.isVisibilityPaused = document.hidden;
            if (this.isVisibilityPaused) {
                this.player.stopMoving();
                this.ui.stopHaptics();
                this.audioManager.stopAmbient();
                this.audioManager.stopLowBatteryWarning();
            } else if (this.state === 'playing' || this.state === 'briefing') {
                this.audioManager.startAmbient(this.currentLevel);
            }
        });
    }

    async requestMouseControl() {
        try {
            await this.player.lock();
        } catch {
            // Some browsers reject the promise as well as firing pointerlockerror.
            this.pauseForMouse(true);
        }
    }

    pauseForMouse(denied = false) {
        if (this.player.isLocked() || this.player.gamepadIndex >= 0) return;
        if (this.state === 'briefing' && denied) this.captureDenied = true;
        this.pauseGame(denied);
    }

    pauseGame(denied = false) {
        if (this.state === 'playing') {
            this.state = 'paused';
            this.player.stopMoving();
            this.audioManager.stopAmbient();
            this.audioManager.stopLowBatteryWarning();
            this.stopCarEngineSounds();
        }
        if (this.state === 'paused') this.ui.showPauseScreen(denied);
    }

    resumeGame() {
        if (this.state !== 'paused') return;
        this.ui.hidePauseScreen();
        this.player.stopMoving();
        this.lastTime = performance.now() / 1000;
        this.audioManager.startAmbient(this.currentLevel);
        this.state = 'playing';
    }

    showIntroVideo() {
        // Show the intro video screen
        this.audioManager.startVideoMusic();
        this.ui.showVideoScreen();
    }

    async startGameWithLoading() {
        this.state = 'loading';
        this.audioManager.stopVideoMusic();

        // Show loading screen
        this.ui.showLoadingScreen('Loading Game...');

        // Let the loading overlay paint, then compile pooled-object shaders
        // before gameplay so the first car/newt appearance cannot stall a frame.
        await new Promise(resolve => requestAnimationFrame(resolve));
        await this.prepareLevel();

        // Show click to start screen (allows proper pointer lock on desktop)
        this.ui.showClickToStartScreen();
    }

    finalizeGameStart() {
        // Initialize audio context (requires user interaction)
        this.audioManager.init();

        // Reset all systems
        this.player.reset();
        this.flashlight.reset();
        this.newtManager.reset();
        this.carManager.reset();
        this.audioManager.reset();
        this.predatorManager.reset();

        // Clear car engine sounds
        this.carEngineSounds.clear();

        // Reset timing
        this.elapsedTime = 0;
        this.lastTime = performance.now() / 1000;

        // Update UI
        this.ui.hideGameOver();
        this.ui.updateScore(0);
        this.ui.updateTime(0);
        this.ui.updateLevel(this.currentLevel);

        this.ui.hapticMedium();
        this.audioManager.startAmbient(this.currentLevel);
        this.newtManager.spawnNewt(this.player.getPosition(), true);

        // Request capture inside the start click, before rendering the reveal.
        if (!this.isMobile) this.requestMouseControl();
        this.beginLevel();
    }

    async beginLevel() {
        this.state = 'briefing';
        this.captureDenied = false;
        this.audioManager.stopLowBatteryWarning();
        this.player.stopMoving();
        if (this.player.controls) this.player.controls.enabled = false;
        this.ui.updateBattery(this.flashlight.getBattery());
        this.ui.updateFlashlightButton(this.flashlight.isOn);

        // Draw the reveal once. The opaque artwork needs no live WebGL loop.
        this.flashlight.update(0, this.elapsedTime);
        this.renderer.render(this.scene, this.camera);
        await this.ui.showLevelStartMessage(this.currentLevel);
        if (this.isMobile && this.ui.isFirstPlay) {
            await this.ui.showMobileOnboarding();
            this.ui.markAsPlayed();
        }

        if (this.player.controls) this.player.controls.enabled = true;
        this.lastTime = performance.now() / 1000;
        this.smoothedDeltaTime = undefined;
        this.state = 'playing';
        // Capture may have been denied or released during the transition.
        if (!this.isMobile) this.pauseForMouse(this.captureDenied);
    }

    async startGame() {
        // This is called for restarting after game over - need full flow
        await this.startGameWithLoading();
    }

    async restartGame() {
        // Reset to level 1
        this.currentLevel = 1;
        this.levelScore = 0;
        this.totalScore = 0;
        this.newtsForNextLevel = getChapter(this.currentLevel).goal;

        // Reset endless mode multipliers
        this.carManager.setDifficultyMultiplier(1);
        this.newtManager.setSpeedMultiplier(1);
        this.flashlight.setExternalDrainMultiplier(1);

        // Stop any running ambient sounds from previous session
        this.audioManager.stopAmbient();

        // Paint the overlay before rebuilding the terrain and its textures.
        this.state = 'loading';
        this.ui.hideGameOver();
        this.ui.showLoadingScreen();
        await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));

        // Reload level 1
        const levelData = this.levelManager.loadLevel(1);
        this.roadCurve = levelData.roadCurve;
        this.roadBounds = levelData.roadBounds;

        // Update player bounds
        this.player.roadBounds = this.roadBounds;

        // Update managers with new road curve
        this.newtManager.setRoadCurve(this.roadCurve);
        this.carManager.setRoadCurve(this.roadCurve);

        // Show loading screen and then click to start
        await this.startGameWithLoading();
    }

    async loadNextLevel() {
        this.state = 'loading';
        this.currentLevel++;

        // Add to total score
        this.totalScore += this.levelScore;
        this.levelScore = 0;

        const { goal, wave } = getChapter(this.currentLevel);
        this.newtsForNextLevel = goal;

        // Endless waves continue on the storm road with escalating difficulty.
        if (wave) {
            this.carManager.setDifficultyMultiplier(1 + wave * 0.15);
            this.newtManager.setSpeedMultiplier(1 + wave * 0.1);
            this.flashlight.setExternalDrainMultiplier(1 + wave * 0.1);

            this.newtManager.reset();
            this.carManager.reset();

            // Reset car engine sounds
            this.stopCarEngineSounds();

            // Update UI
            this.ui.updateLevel(this.currentLevel);
            this.ui.updateScore(this.totalScore);
            this.beginLevel();
            return;
        }

        // Normal level transition (level 1->2, 2->3)
        // Show loading screen
        this.ui.showLoadingScreen(`Loading Level ${this.currentLevel}...`);

        // Stop ambient audio
        this.audioManager.stopAmbient();

        // Small delay for loading screen to render
        await new Promise(resolve => setTimeout(resolve, 100));

        // Load new level
        const levelData = this.levelManager.loadLevel(this.currentLevel);
        this.roadCurve = levelData.roadCurve;
        this.roadBounds = levelData.roadBounds;

        // Update player
        this.player.reset();
        this.player.roadBounds = this.roadBounds;

        // Update managers
        this.newtManager.reset();
        this.newtManager.setRoadCurve(this.roadCurve);
        this.carManager.reset();
        this.carManager.setRoadCurve(this.roadCurve);

        // Reset flashlight
        this.flashlight.reset();

        // Reset car engine sounds
        this.stopCarEngineSounds();

        // Clear predator
        this.predatorManager.reset();

        // Compile the new level while its loading overlay is still visible.
        await this.prepareLevel();

        this.newtManager.spawnNewt(this.player.getPosition(), true);

        // Hide loading screen
        this.ui.hideLoadingScreen();

        // Update UI
        this.ui.updateLevel(this.currentLevel);
        this.ui.updateScore(this.totalScore);
        this.audioManager.startAmbient(this.currentLevel);
        this.beginLevel();
    }

    async prepareLevel() {
        // Medium and high share a light layout. Low removes two lights and
        // shadows, requiring different shader programs.
        if (!this.isMobile && this.graphicsProfile.qualityLevel > 1) {
            const light = this.flashlight;
            const fill = light.fillLight.intensity;
            const glow = light.outerGlow.intensity;
            try {
                light.setQualityLevel(this.qualityLevel === 1 ? 2 : 1);
                await this.compileSceneShaders();
                this.warmUpTraffic();
            } finally {
                light.setQualityLevel(this.qualityLevel);
                light.fillLight.intensity = fill;
                light.outerGlow.intensity = glow;
            }
        }
        await this.compileSceneShaders();
        if (!this.isMobile || this.graphicsProfile.name === 'android-browser') this.warmUpTraffic();
    }

    async compileSceneShaders() {
        try {
            await this.renderer.compileAsync(this.scene, this.camera);
        } catch (error) {
            console.warn('Async shader warmup failed; using synchronous fallback.', error);
            this.renderer.compile(this.scene, this.camera);
        }
    }

    // Some drivers defer pipeline setup and buffer uploads until the
    // first draw. Draw a sample of each model under the loading screen.
    warmUpTraffic() {
        const { renderer, camera } = this;
        const scissor = renderer.getScissor(new THREE.Vector4());
        const scissorTest = renderer.getScissorTest();
        const samples = [];
        for (const pool of this.carManager.carPool.values()) {
            if (pool.available.length) samples.push(pool.available[0]);
        }
        const newt = this.newtManager.newtPool.find(mesh => mesh.parent === this.scene);
        if (newt) samples.push(newt);
        const positions = samples.map(mesh => mesh.position.clone());
        const center = camera.getWorldDirection(new THREE.Vector3()).multiplyScalar(8).add(camera.position);
        try {
            for (const mesh of samples) {
                mesh.position.copy(center);
                mesh.visible = true;
            }
            renderer.setScissor(0, 0, 1, 1);
            renderer.setScissorTest(true);
            renderer.render(this.scene, camera);
        } finally {
            renderer.setScissor(scissor);
            renderer.setScissorTest(scissorTest);
            samples.forEach((mesh, i) => {
                mesh.position.copy(positions[i]);
                mesh.visible = false;
            });
        }
    }

    gameOver(reason) {
        this.state = 'gameover';

        if (reason === 'car' || reason === 'stealth-car') {
            this.ui.hapticCarHit();
            this.ui.triggerCarHitEffect();
        } else {
            this.ui.hapticError();
        }

        // Stop audio
        this.audioManager.stopAmbient();

        // Stop car engine sounds
        this.stopCarEngineSounds();

        // Play appropriate sound
        if (reason === 'car' || reason === 'stealth-car') {
            this.audioManager.playCarHitSound();
        }
        // Predator sounds already played before gameOver is called
        if (reason !== 'mountain-lion' && reason !== 'bear' && reason !== 'trench') {
            this.audioManager.playGameOverSound();
        }

        // Unlock pointer
        this.player.unlock();

        // Reset camera rotation
        this.camera.rotation.z = 0;

        // Calculate final score
        const finalScore = this.totalScore + this.levelScore;

        // Update high score
        if (finalScore > this.highScore) {
            this.highScore = finalScore;
            localStorage.setItem('newtRescueHighScore', this.highScore);
        }

        // Show game over screen
        this.ui.showGameOver(reason, finalScore, this.elapsedTime, this.highScore, this.currentLevel);
    }

    update(deltaTime) {
        if (this.state !== 'playing') return;

        // Update elapsed time
        this.elapsedTime += deltaTime;

        this.levelManager.updateWeather(deltaTime);

        // Update rain/dust and splashes through level manager
        this.levelManager.updateRain(deltaTime, this.player.getPosition());
        this.levelManager.updateSplashes(deltaTime, this.player.getPosition());

        // Update moths and toads
        this.levelManager.updateMoths(deltaTime);
        this.levelManager.updateWesternToads(deltaTime);

        // Update player
        const isMoving = this.player.update(deltaTime);
        this.applyCameraEffects(deltaTime, isMoving);

        // Play footsteps if moving
        if (isMoving) {
            this.audioManager.playFootstep();
        }

        // Check danger zones based on level
        const dangerCheck = this.checkDangerZones();
        if (dangerCheck.inDanger) {
            this.handleDangerZone(dangerCheck);
            return;
        }

        // Update flashlight
        this.flashlight.update(deltaTime, this.elapsedTime);

        // Update newts
        const rescuedNewts = this.newtManager.update(
            deltaTime,
            this.elapsedTime,
            this.player.getPosition()
        );

        if (rescuedNewts && rescuedNewts.length > 0) {
            let hasBonus = false;
            for (let i = 0; i < rescuedNewts.length; i++) {
                const newt = rescuedNewts[i];
                if (newt.isBonus) hasBonus = true;
                this.audioManager.playRescueSound();
                this.ui.showRescueFeedback();
                this.flashlight.recharge(8);
                this.ui.showBatteryBoost();
                if (newt.mesh) {
                    this.newtManager.createRescueEffect(newt.mesh.position, newt.isBonus);
                }
                this.flashlight.pulseOnRescue();
            }
            this.ui.hapticNewtPickup(hasBonus);
            this.ui.triggerNewtPickupEffect();

            // Update score
            this.levelScore += rescuedNewts.length;
            const displayScore = this.totalScore + this.levelScore;
            this.ui.updateScore(displayScore, this.levelScore);
            this.ui.updateBattery(this.flashlight.getBattery());

            // Check for level progression
            if (this.levelScore >= this.newtsForNextLevel) {
                this.loadNextLevel();
                return;
            }
        }

        // Update cars
        this.carManager.update(deltaTime, this.elapsedTime);

        // Check for cars crushing newts
        const crushedNewts = this.carManager.checkNewtCollisions(this.newtManager.getNewts());
        crushedNewts.forEach(newt => {
            this.newtManager.crushNewt(newt);
            this.audioManager.playNewtCrushSound();
        });

        // Update car engine sounds
        this.updateCarEngineSounds();

        // Check car collision
        const collisionResult = this.carManager.checkCollision(
            this.player.getCollisionBox()
        );
        if (collisionResult.collision) {
            this.gameOver(collisionResult.isStealth ? 'stealth-car' : 'car');
            return;
        }

        // Check near-miss
        const nearMissResult = this.carManager.checkNearMiss(
            this.player.getNearMissBox(),
            this.player.getCollisionBox()
        );
        if (nearMissResult) {
            this.audioManager.playNearMissSound();
            this.ui.triggerNearMissEffect();
            this.ui.hapticWarning();
        }

        // Check battery
        if (this.flashlight.isDead()) {
            this.gameOver('battery');
            return;
        }

        // Low battery warning
        if (this.flashlight.isLowBattery()) {
            this.audioManager.startLowBatteryWarning();
        } else {
            this.audioManager.stopLowBatteryWarning();
        }

        // Update UI
        this.ui.updateBattery(this.flashlight.getBattery());
        this.ui.updateTime(this.elapsedTime);
    }

    applyCameraEffects(deltaTime, isMoving) {
        this.cameraEffectTime += deltaTime;
        const motionScale = this.isMobile ? 0.55 : 1;
        const intensity = (isMoving ? 1 : 0.25) * motionScale;
        const bob = isMoving
            ? (Math.sin(this.cameraEffectTime * 9) * 0.025 + Math.sin(this.cameraEffectTime * 18) * 0.01) * motionScale
            : 0;
        this.camera.position.y += bob - this.cameraBobOffset;
        this.cameraBobOffset = bob;

        const stormLean = this.currentLevel === 3 ? Math.sin(this.cameraEffectTime * 0.65) * 0.008 * motionScale : 0;
        this.camera.rotation.z = Math.sin(this.cameraEffectTime * 4.5) * 0.003 * intensity + stormLean;
    }

    checkDangerZones() {
        const playerPos = this.player.getPosition();
        const dangerZones = this.levelManager.dangerZones;
        const lateralDist = this.roadCurve.lateralAt(playerPos.x, playerPos.z);

        // Check mountain lion territory (right side relative to road center)
        if (lateralDist > dangerZones.mountainLion + 4) {
            return { inDanger: true, type: 'predator', predator: 'mountain lion' };
        }

        // Check bear territory (left side relative to road center)
        if (lateralDist < dangerZones.bear) {
            const depth = Math.abs(lateralDist - dangerZones.bear);
            const attackChance = Math.min(0.02 + (depth * 0.01), 0.15);

            if (Math.random() < attackChance) {
                return { inDanger: true, type: 'predator', predator: 'bear' };
            }
        }

        return { inDanger: false };
    }

    async handleDangerZone(dangerInfo) {
        if (dangerInfo.type === 'predator') {
            this.state = 'attacked';
            this.player.unlock();
            const predator = dangerInfo.predator || 'mountain lion';
            const playerPos = this.player.getPosition().clone();

            // Use the real animal model for the encounter, with primitives only
            // as a fallback if the asset cannot load.
            await this.predatorManager.modelsReady;
            if (this.state !== 'attacked') return;

            this.predatorManager.spawnPredator(predator, playerPos);
            // Compile the visible animal before starting the clock so a first-time
            // shader stall cannot skip the approach and pounce.
            await this.compileSceneShaders();
            if (this.state !== 'attacked') return;

            this.audioManager.playPredatorAttackSound(predator);

            this.predatorManager.animateAttack(playerPos, 2200, () => {
                this.ui.triggerPredatorAttack(predator);
                setTimeout(() => {
                    this.predatorManager.removePredator();
                    this.gameOver(predator === 'mountain lion' ? 'mountain-lion' : 'bear');
                }, 500);
            });
        }
    }

    stopCarEngineSounds() {
        this.carEngineSounds.forEach(sound => this.audioManager.stopCarEngine(sound));
        this.carEngineSounds.clear();
    }

    updateCarEngineSounds() {
        const cars = this.carManager.getCars();
        const playerPos = this.player.getPosition();

        // Add sounds for new cars
        cars.forEach(car => {
            if (!this.carEngineSounds.has(car) && !car.isStealth) {
                const sound = this.audioManager.playCarEngine(car);
                if (sound) {
                    this.carEngineSounds.set(car, sound);
                }
            }
        });

        // Update existing sounds and remove old ones
        this.carEngineSounds.forEach((sound, car) => {
            if (!cars.includes(car)) {
                this.audioManager.stopCarEngine(sound);
                this.carEngineSounds.delete(car);
            } else {
                const distance = playerPos.distanceTo(car.mesh.position);
                const relX = car.mesh.position.x - playerPos.x;
                const relZ = car.mesh.position.z - playerPos.z;
                const yaw = this.camera.rotation.y;
                const pan = THREE.MathUtils.clamp((relX * Math.cos(yaw) - relZ * Math.sin(yaw)) / 12, -1, 1);
                this.audioManager.updateCarEngine(sound, distance, car.speed, pan);
            }
        });
    }

    async showLeaderboard() {
        this.ui.showLeaderboard(null);
        this.ui.showLeaderboardLoading();

        const result = await this.leaderboard.fetchTopScores(5);

        if (result.success) {
            this.ui.renderLeaderboard(result.scores, result.offline);
        } else {
            this.ui.showLeaderboardError(result.error);
        }
    }

    async submitScore() {
        const playerName = this.ui.getPlayerName();
        const gameData = this.ui.getLastGameData();

        if (!playerName) {
            this.ui.setSubmitStatus('Please enter your name', true);
            return;
        }

        if (!gameData) {
            this.ui.setSubmitStatus('No game data to submit', true);
            return;
        }

        this.ui.savePlayerName(playerName);
        this.ui.setSubmitButtonLoading(true);

        const result = await this.leaderboard.submitScore(
            playerName,
            gameData.score,
            gameData.time,
            gameData.reason
        );

        this.ui.setSubmitButtonLoading(false);

        if (result.success) {
            this.ui.setSubmitStatus(result.pending
                ? 'Saved on this device. Will sync when connected.'
                : 'Score saved and synced!');
            this.ui.disableScoreSubmission(result.pending);
        } else {
            this.ui.setSubmitStatus('Failed to submit: ' + result.error, true);
        }
    }

    animate() {
        requestAnimationFrame(() => this.animate());
        if (this.state !== 'playing' && this.state !== 'attacked') return;

        const nowMs = performance.now();
        const currentTime = nowMs / 1000;
        let deltaTime = Math.min(currentTime - this.lastTime, 0.1);

        this.updateAdaptiveQuality(deltaTime * 1000, nowMs);

        if (this.smoothedDeltaTime === undefined) {
            this.smoothedDeltaTime = deltaTime;
        }
        this.smoothedDeltaTime = this.smoothedDeltaTime * 0.8 + deltaTime * 0.2;
        deltaTime = this.smoothedDeltaTime;

        this.lastTime = currentTime;

        if (this.isVisibilityPaused) {
            return;
        }

        this.update(deltaTime);

        // Render scene
        this.renderer.render(this.scene, this.camera);
    }
}

// Wait for the bundled terrain images before building the first set of materials.
window.addEventListener('load', () => new Game(), { once: true });
