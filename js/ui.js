// ui.js - HUD and UI management
import { getChapter } from './chapters.js';
import { HAPTIC_PATTERNS, triggerVibration, cancelVibration } from './haptics.js';

export class UIManager {
    constructor() {
        // Get DOM elements
        this.startScreen = document.getElementById('start-screen');
        this.pauseScreen = document.getElementById('pause-screen');
        this.resumeButton = document.getElementById('resume-button');
        this.gameoverScreen = document.getElementById('gameover-screen');
        this.hud = document.getElementById('hud');
        this.vignette = document.getElementById('vignette');
        this.gameContainer = document.getElementById('game-container');
        this.mobileControls = document.getElementById('mobile-controls');

        // HUD elements
        this.batteryFill = document.getElementById('battery-fill');
        this.batteryPercent = document.getElementById('battery-percent');
        this.scoreElement = document.getElementById('score');
        this.timeElement = document.getElementById('time');

        // Game over elements
        this.gameoverTitle = document.getElementById('gameover-title');
        this.gameoverReason = document.getElementById('gameover-reason');
        this.finalScore = document.getElementById('final-score');
        this.finalTime = document.getElementById('final-time');
        this.highScoreElement = document.getElementById('high-score');

        // Leaderboard elements
        this.leaderboardModal = document.getElementById('leaderboard-modal');
        this.leaderboardList = document.getElementById('leaderboard-list');
        this.playerNameInput = document.getElementById('player-name');
        this.submitScoreBtn = document.getElementById('submit-score-btn');
        this.submitStatus = document.getElementById('submit-status');
        this.leaderboardBtn = document.getElementById('leaderboard-btn');
        this.viewLeaderboardBtn = document.getElementById('view-leaderboard-btn');
        this.closeLeaderboardBtn = document.getElementById('close-leaderboard-btn');

        // Buttons
        this.startButton = document.getElementById('start-button');
        this.restartButton = document.getElementById('restart-button');
        this.flashlightToggleBtn = document.getElementById('flashlight-toggle-btn');
        this.quickTurnBtn = document.getElementById('quick-turn-btn');
        this.howToPlayBtn = document.getElementById('how-to-play-btn');
        this.howToPlayDialog = document.getElementById('how-to-play-dialog');

        this.isMobile = this.detectMobile();

        this.onFlashlightToggleCallback = null;
        this.onQuickTurnCallback = null;

        // A second thumb may not generate a click while the first is walking.
        // Handle touch immediately and suppress its synthetic mouse click.
        const bindAction = (button, action) => {
            button.addEventListener('touchstart', event => {
                event.preventDefault();
                action();
            }, { passive: false });
            button.addEventListener('click', action);
        };
        bindAction(this.flashlightToggleBtn, () => this.onFlashlightToggleCallback?.());
        bindAction(document.getElementById('pause-btn'), () => this.onPause?.());
        bindAction(this.quickTurnBtn, () => this.onQuickTurnCallback?.());

        this.hasHaptics = typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function';
        this.carHitTimer = null;
        this.pickupPulseTimer = null;

        // First time player check for onboarding
        this.isFirstPlay = !localStorage.getItem('newtRescuePlayed');

        // Store last game data for submission
        this.lastGameData = null;

        // Create battery boost indicator
        this.createBatteryBoostIndicator();

        // Create level indicator
        this.createLevelIndicator();

        // Create loading screen
        this.createLoadingScreen();

        // Create video screen
        this.createVideoScreen();

        // Create click to start screen
        this.createClickToStartScreen();

        // Load saved player name
        const savedName = localStorage.getItem('newtRescuePlayerName');
        if (savedName && this.playerNameInput) {
            this.playerNameInput.value = savedName;
        }

        // Setup fullscreen buttons (both start screen and floating bottom-right E2E button)
        this.fullscreenStartBtn = document.getElementById('fullscreen-start-btn');
        this.fullscreenBtn = document.getElementById('fullscreen-btn');

        this.autoFullscreenOptOut = false;
        this.hasUserInteracted = false;
        this.autoFullscreenWarned = false;
        this.fullscreenRequestPending = false;

        const enterFullscreen = () => {
            const el = document.documentElement;
            if (!el.requestFullscreen || document.fullscreenElement || this.fullscreenRequestPending) {
                return Promise.resolve(false);
            }
            this.fullscreenRequestPending = true;
            return el.requestFullscreen()
                .then(() => true)
                .catch(err => {
                    // Browsers reject requests without a recent user gesture.
                    if (!this.autoFullscreenWarned) {
                        this.autoFullscreenWarned = true;
                        console.warn(`Fullscreen unavailable: ${err.message} (${err.name})`);
                    }
                    return false;
                })
                .finally(() => {
                    this.fullscreenRequestPending = false;
                });
        };

        // Phones/tablets go fullscreen by default in landscape. Browsers only
        // allow that shortly after a tap/click, so retry on interactions and
        // whenever the device rotates into landscape.
        const tryAutoFullscreen = () => {
            if (this.autoFullscreenOptOut || document.fullscreenElement) return;
            const isTouchDevice = window.matchMedia('(pointer: coarse)').matches || this.isMobile;
            const isLandscape = window.matchMedia('(orientation: landscape)').matches;
            if (isTouchDevice && isLandscape) enterFullscreen();
        };

        const toggleFullscreen = () => {
            this.hapticLight();
            if (!document.fullscreenElement) {
                this.autoFullscreenOptOut = false;
                enterFullscreen();
            } else {
                this.autoFullscreenOptOut = true;
                document.exitFullscreen().catch(err => {
                    console.error(`Error exiting fullscreen: ${err.message}`);
                });
            }
        };

        if (this.fullscreenStartBtn) {
            this.fullscreenStartBtn.addEventListener('click', toggleFullscreen);
        }
        if (this.howToPlayBtn && this.howToPlayDialog) {
            this.howToPlayBtn.addEventListener('click', () => {
                this.hapticLight();
                if (!this.howToPlayDialog.open) {
                    this.howToPlayDialog.showModal();
                }
            });
            if (!('closedBy' in HTMLDialogElement.prototype)) {
                const isOutsideDialog = (e) => {
                    const r = this.howToPlayDialog.getBoundingClientRect();
                    return e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom;
                };
                let pressedOutside = false;
                this.howToPlayDialog.addEventListener('pointerdown', (e) => {
                    pressedOutside = isOutsideDialog(e);
                });
                this.howToPlayDialog.addEventListener('pointerup', (e) => {
                    if (pressedOutside && isOutsideDialog(e)) {
                        this.howToPlayDialog.close();
                    }
                });
            }
        }
        if (this.fullscreenBtn) {
            this.fullscreenBtn.addEventListener('click', toggleFullscreen);
        }

        // Keep icons synchronized with fullscreen state
        document.addEventListener('fullscreenchange', () => {
            if (!document.fullscreenElement) {
                // Exiting (button, Esc, or Android back) opts out of auto-fullscreen.
                this.autoFullscreenOptOut = true;
            } else {
                this.autoFullscreenWarned = false;
            }
            const iconClass = document.fullscreenElement ? 'fa-compress' : 'fa-expand';
            if (this.fullscreenStartBtn) {
                const icon = this.fullscreenStartBtn.querySelector('i');
                if (icon) {
                    icon.className = `fas ${iconClass}`;
                }
            }
            if (this.fullscreenBtn) {
                const icon = this.fullscreenBtn.querySelector('i');
                if (icon) {
                    icon.className = `fas ${iconClass}`;
                }
            }
        });

        const onUserInteraction = (event) => {
            this.hasUserInteracted = true;
            // Let the fullscreen buttons toggle normally instead of flipping
            // state twice (pointerdown auto-enter, then click toggle-exit).
            const target = event.target;
            if (target && target.closest && target.closest('#fullscreen-btn, #fullscreen-start-btn')) {
                return;
            }
            tryAutoFullscreen();
        };
        document.addEventListener('pointerdown', onUserInteraction);
        document.addEventListener('touchstart', onUserInteraction, { passive: true });
        const landscapeQuery = window.matchMedia('(orientation: landscape)');
        if (landscapeQuery.addEventListener) {
            landscapeQuery.addEventListener('change', (event) => {
                if (event.matches && this.hasUserInteracted) tryAutoFullscreen();
            });
        }
    }

    detectMobile() {
        return /Android|webOS|iPhone|iPad|iPod|BlackBerry|IEMobile|Opera Mini/i.test(navigator.userAgent) ||
            (window.matchMedia && window.matchMedia('(max-width: 768px)').matches) ||
            (window.matchMedia && window.matchMedia('(pointer: coarse)').matches) ||
            (navigator.maxTouchPoints > 0 && window.matchMedia && window.matchMedia('(hover: none)').matches) ||
            ('ontouchstart' in window);
    }

    createBatteryBoostIndicator() {
        const boost = document.createElement('div');
        boost.id = 'battery-boost';
        boost.innerHTML = '+8% <i class="fas fa-battery-full"></i>';
        document.body.appendChild(boost);
        this.batteryBoost = boost;

        this.createRescueFeedback();
    }

    createRescueFeedback() {
        const feedback = document.createElement('div');
        feedback.id = 'rescue-feedback';
        feedback.innerHTML = '<i class="fas fa-frog"></i> Newt Rescued!';
        document.body.appendChild(feedback);
        this.rescueFeedback = feedback;
    }

    createLevelIndicator() {
        const levelIndicator = document.createElement('div');
        levelIndicator.id = 'level-indicator';
        levelIndicator.className = 'hidden';
        levelIndicator.innerHTML = `
            <i class="fas fa-layer-group" aria-hidden="true"></i>
            <span id="level-number"></span>
            <span class="portrait-only" id="level-progress"></span>`;
        document.body.appendChild(levelIndicator);
        this.levelIndicator = levelIndicator;
        this.levelNumberElement = levelIndicator.querySelector('#level-number');
        this.levelProgress = levelIndicator.querySelector('#level-progress');
        this.updateLevel(1);
    }

    createLoadingScreen() {
        const loadingScreen = document.createElement('div');
        loadingScreen.id = 'loading-screen';
        loadingScreen.className = 'overlay hidden';
        loadingScreen.innerHTML = `
            <div class="overlay-content loading-content">
                <div class="loading-spinner">
                    <i class="fas fa-circle-notch fa-spin"></i>
                </div>
                <h2 id="loading-text">Loading...</h2>
                <p class="loading-subtitle">Alma Bridge Road · Lexington Reservoir</p>
            </div>
        `;
        document.body.appendChild(loadingScreen);
        this.loadingScreen = loadingScreen;
        this.loadingText = document.getElementById('loading-text');
    }

    createClickToStartScreen() {
        const clickScreen = document.createElement('div');
        clickScreen.id = 'click-to-start-screen';
        clickScreen.className = 'overlay hidden';
        const title = this.isMobile ? 'Tap to Start' : 'Click to Start';
        const prompt = this.isMobile ? 'Tap anywhere to begin the rescue mission' : 'Click anywhere to begin the rescue mission';
        clickScreen.innerHTML = `
            <div class="overlay-content click-to-start-content">
                <div class="click-prompt">
                    <i class="fas fa-hand-pointer"></i>
                    <h2>${title}</h2>
                    <p>${prompt}</p>
                </div>
            </div>
        `;
        document.body.appendChild(clickScreen);
        this.clickToStartScreen = clickScreen;

        // Add click handler
        clickScreen.addEventListener('click', () => {
            this.hideClickToStartScreen();
            if (this.onClickToStartCallback) {
                this.onClickToStartCallback();
            }
        });
    }

    showClickToStartScreen() {
        this.clickToStartScreen.classList.remove('hidden');
        this.hideLoadingScreen();
    }

    hideClickToStartScreen() {
        this.clickToStartScreen.classList.add('hidden');
    }

    onClickToStart(callback) {
        this.onClickToStartCallback = callback;
    }

    createVideoScreen() {
        const videoScreen = document.createElement('div');
        videoScreen.id = 'video-screen';
        videoScreen.className = 'overlay hidden';
        videoScreen.innerHTML = `
            <div class="video-container">
                <video id="game-intro-video" playsinline preload="metadata">
                    <source src="assets/intro_video.mp4" type="video/mp4">
                </video>
                <button id="skip-video-btn" class="skip-button">
                    <i class="fas fa-forward"></i> Skip
                </button>
            </div>
        `;
        document.body.appendChild(videoScreen);
        this.videoScreen = videoScreen;
        this.videoElement = document.getElementById('game-intro-video');
        this.skipVideoBtn = document.getElementById('skip-video-btn');

        // Skip button event
        this.skipVideoBtn.addEventListener('click', () => {
            this.hideVideoScreen();
            if (this.onVideoCompleteCallback) {
                this.onVideoCompleteCallback();
            }
        });
    }

    showVideoScreen() {
        this.videoScreen.classList.remove('hidden');
        this.hideStartScreen();

        // Play the video
        this.videoElement.currentTime = 0;
        const playPromise = this.videoElement.play();

        if (playPromise !== undefined) {
            playPromise.catch(error => {
                // Auto-play was prevented, skip to loading
                console.log('Video autoplay prevented:', error);
                this.hideVideoScreen();
                if (this.onVideoCompleteCallback) {
                    this.onVideoCompleteCallback();
                }
            });
        }

        // Listen for video end
        this.videoElement.onended = () => {
            this.hideVideoScreen();
            if (this.onVideoCompleteCallback) {
                this.onVideoCompleteCallback();
            }
        };
    }

    hideVideoScreen() {
        this.videoScreen.classList.add('hidden');
        this.videoElement.pause();
        this.videoElement.currentTime = 0;
    }

    onVideoComplete(callback) {
        this.onVideoCompleteCallback = callback;
    }

    showLoadingScreen(text = 'Loading...') {
        this.loadingText.textContent = text;
        this.loadingScreen.classList.remove('hidden');
        this.hideGameScreen();
    }

    hideLoadingScreen() {
        this.loadingScreen.classList.add('hidden');
        this.showGameScreen();
    }

    updateLevel(level) {
        const { goal, wave } = getChapter(level);
        this.levelGoal = goal;
        this.levelNumberElement.textContent = wave ? `Wave ${wave}` : level;
        this.levelIndicator.classList.toggle('wave', !!wave);
        this.levelProgress.textContent = `0 / ${goal}`;
    }

    showLevelStartMessage(level) {
        const { title, icon, hint, goal, wave } = getChapter(level);
        const number = String(wave || level).padStart(2, '0');
        const message = document.createElement('section');
        message.id = 'level-start-message';
        message.className = wave ? 'wave' : 'level-' + level;
        message.setAttribute('role', 'status');
        message.innerHTML = `
            <div class="level-start-content">
                <div class="level-badge"><i class="fas fa-${icon}" aria-hidden="true"></i>${wave ? 'Wave' : 'Level'} ${number}</div>
                <h2>${title}</h2>
                <p class="level-goal">Rescue <strong>${goal} newts</strong></p>
                <p class="level-hint">${hint}</p>
            </div>
        `;
        document.body.appendChild(message);
        // The simulation stays suspended until the entire fade has finished.
        return new Promise(resolve => {
            requestAnimationFrame(() => message.classList.add('show'));
            setTimeout(() => {
                message.classList.remove('show');
                setTimeout(() => {
                    message.remove();
                    resolve();
                }, 450);
            }, 3600);
        });
    }

    showRescueFeedback() {
        if (this.rescueFeedback) {
            this.rescueFeedback.classList.remove('show');
            void this.rescueFeedback.offsetWidth;
            this.rescueFeedback.classList.add('show');
        }
    }

    showStartScreen() {
        this.startScreen.classList.remove('hidden');
        this.gameoverScreen.classList.add('hidden');
        this.hud.classList.add('hidden');
        this.loadingScreen.classList.add('hidden');
    }

    hideStartScreen() {
        if (this.howToPlayDialog && this.howToPlayDialog.open) {
            this.howToPlayDialog.close();
        }
        this.startScreen.classList.add('hidden');
    }

    showPauseScreen(denied) {
        const hint = document.getElementById('pause-hint');
        if (this.isMobile) {
            hint.textContent = 'Walk over newts to rescue them and recharge your light.';
        } else {
            hint.textContent = denied
                ? 'Allow mouse control in your browser, then try again.'
                : 'Resume to control the camera with your mouse.';
        }
        this.pauseScreen.classList.remove('hidden');
        this.resumeButton.focus();
    }

    hidePauseScreen() {
        this.pauseScreen.classList.add('hidden');
    }

    showGameScreen() {
        this.hud.classList.remove('hidden');
        if (this.isMobile) {
            this.mobileControls.classList.remove('hidden');
        }
        if (this.levelIndicator) {
            this.levelIndicator.classList.remove('hidden');
        }
    }

    hideGameScreen() {
        this.hud.classList.add('hidden');
        if (this.mobileControls) {
            this.mobileControls.classList.add('hidden');
        }
        if (this.levelIndicator) {
            this.levelIndicator.classList.add('hidden');
        }
    }

    showGameOver(reason, score, time, highScore, level = 1) {
        this.gameoverScreen.classList.remove('hidden');
        this.hideGameScreen();

        // Store game data for leaderboard submission
        this.lastGameData = { score, time, reason };

        // Reset submission UI
        if (this.submitScoreBtn) {
            this.submitScoreBtn.disabled = false;
            this.submitScoreBtn.innerHTML = '<i class="fas fa-trophy"></i> Submit Score';
        }
        if (this.submitStatus) {
            this.submitStatus.textContent = '';
            this.submitStatus.className = '';
        }

        // Set reason text based on death type
        if (reason === 'battery') {
            this.gameoverTitle.innerHTML = '<i class="fas fa-battery-empty"></i> Battery Dead!';
            this.gameoverReason.textContent = 'Your flashlight ran out of power.';
        } else if (reason === 'car') {
            this.gameoverTitle.innerHTML = '<i class="fas fa-car-burst"></i> Hit by Vehicle!';
            this.gameoverReason.textContent = 'You were struck by a vehicle.';
        } else if (reason === 'stealth-car') {
            this.gameoverTitle.innerHTML = '<i class="fas fa-ghost"></i> Stealth Vehicle!';
            this.gameoverReason.textContent = 'A silent vehicle came out of nowhere!';
        } else if (reason === 'mountain-lion') {
            this.gameoverTitle.innerHTML = '<i class="fas fa-paw"></i> Mountain Lion Attack!';
            this.gameoverReason.textContent = 'A mountain lion ambushed you in the dark forest.';
        } else if (reason === 'bear') {
            this.gameoverTitle.innerHTML = '<i class="fas fa-paw"></i> Bear Attack!';
            this.gameoverReason.textContent = 'A bear attacked you in the dense woods.';
        }

        // Set stats
        this.finalScore.textContent = score;
        this.finalTime.textContent = this.formatTime(time);
        this.highScoreElement.textContent = highScore;
    }

    hideGameOver() {
        this.gameoverScreen.classList.add('hidden');
    }

    updateBattery(percent) {
        // Update bar width
        this.batteryFill.style.width = `${percent}%`;

        // Update text
        this.batteryPercent.textContent = `${Math.round(percent)}%`;

        // Update color class
        this.batteryFill.classList.remove('medium', 'low');
        if (percent < 20) {
            this.batteryFill.classList.add('low');
        } else if (percent < 50) {
            this.batteryFill.classList.add('medium');
        }
    }

    updateScore(score, levelScore = 0) {
        this.scoreElement.textContent = score;
        this.levelProgress.textContent = `${levelScore} / ${this.levelGoal}`;
    }

    updateTime(seconds) {
        this.timeElement.textContent = this.formatTime(seconds);
    }

    formatTime(seconds) {
        const mins = Math.floor(seconds / 60);
        const secs = Math.floor(seconds % 60);
        return `${mins}:${secs.toString().padStart(2, '0')}`;
    }

    triggerNearMissEffect() {
        this.vignette.classList.add('active');

        setTimeout(() => {
            this.vignette.classList.remove('active');
        }, 300);
    }

    triggerCarHitEffect() {
        if (this.carHitTimer) {
            clearTimeout(this.carHitTimer);
        }
        if (this.vignette) {
            this.vignette.classList.remove('car-hit');
            void this.vignette.offsetWidth;
            this.vignette.classList.add('car-hit');
        }
        if (this.gameContainer) {
            this.gameContainer.classList.remove('impact-shake');
            void this.gameContainer.offsetWidth;
            this.gameContainer.classList.add('impact-shake');
        }
        this.carHitTimer = setTimeout(() => {
            if (this.vignette) this.vignette.classList.remove('car-hit');
            if (this.gameContainer) this.gameContainer.classList.remove('impact-shake');
            this.carHitTimer = null;
        }, 420);
    }

    triggerNewtPickupEffect() {
        if (!this.gameContainer) return;
        if (this.pickupPulseTimer) {
            clearTimeout(this.pickupPulseTimer);
        }
        this.gameContainer.classList.remove('pickup-pulse');
        void this.gameContainer.offsetWidth;
        this.gameContainer.classList.add('pickup-pulse');
        this.pickupPulseTimer = setTimeout(() => {
            if (this.gameContainer) this.gameContainer.classList.remove('pickup-pulse');
            this.pickupPulseTimer = null;
        }, 220);
    }

    showBatteryBoost() {
        if (this.batteryBoost) {
            this.batteryBoost.classList.remove('show');
            // Force reflow to restart animation
            void this.batteryBoost.offsetWidth;
            this.batteryBoost.classList.add('show');
        }
    }

    triggerPredatorAttack(predatorType) {
        // Create predator attack overlay
        const overlay = document.createElement('div');
        overlay.id = 'predator-attack';
        overlay.innerHTML = `
            <div class="predator-icon">
                <i class="fas fa-paw"></i>
            </div>
            <div class="predator-name">${predatorType.toUpperCase()}!</div>
        `;
        document.body.appendChild(overlay);

        // Animate in
        setTimeout(() => overlay.classList.add('active'), 50);

        // Remove after game over shows
        setTimeout(() => {
            if (overlay.parentNode) {
                overlay.parentNode.removeChild(overlay);
            }
        }, 1500);
    }

    triggerMachineryAccident() {
        // Create machinery accident overlay
        const overlay = document.createElement('div');
        overlay.id = 'machinery-accident';
        overlay.innerHTML = `
            <div class="machinery-icon">
                <i class="fas fa-exclamation-triangle"></i>
            </div>
            <div class="machinery-text">MACHINERY ACCIDENT!</div>
        `;
        document.body.appendChild(overlay);

        // Animate in
        setTimeout(() => overlay.classList.add('active'), 50);

        // Remove after game over shows
        setTimeout(() => {
            if (overlay.parentNode) {
                overlay.parentNode.removeChild(overlay);
            }
        }, 1500);
    }

    // Leaderboard methods
    showLeaderboard(scores) {
        this.leaderboardModal.classList.remove('hidden');
        this.renderLeaderboard(scores);
    }

    hideLeaderboard() {
        this.leaderboardModal.classList.add('hidden');
    }

    renderLeaderboard(scores, offline = false) {
        const notice = offline ? '<p class="leaderboard-empty">Offline — scores saved on this device. Pending scores sync when connected.</p>' : '';
        if (!scores || scores.length === 0) {
            this.leaderboardList.innerHTML = notice + '<p class="leaderboard-empty">No scores yet. Be the first!</p>';
            return;
        }

        const rankClasses = ['gold', 'silver', 'bronze', '', ''];
        const rankIcons = ['🥇', '🥈', '🥉', '4', '5'];

        let html = notice;
        scores.forEach((entry, index) => {
            const rankClass = rankClasses[index] || '';
            html += `
                <div class="leaderboard-entry">
                    <div class="leaderboard-rank ${rankClass}">${index + 1}</div>
                    <div class="leaderboard-info">
                        <div class="leaderboard-name">${this.escapeHtml(entry.player_name)}</div>
                        <div class="leaderboard-details">
                            ${this.formatTime(entry.time_survived)} survived
                        </div>
                    </div>
                    <div class="leaderboard-score">${entry.score}</div>
                </div>
            `;
        });

        this.leaderboardList.innerHTML = html;
    }

    showLeaderboardLoading() {
        this.leaderboardList.innerHTML = '<p class="loading"><i class="fas fa-spinner fa-spin"></i> Loading...</p>';
    }

    showLeaderboardError(message) {
        this.leaderboardList.innerHTML = `<p class="leaderboard-empty">Error: ${message}</p>`;
    }

    setSubmitStatus(message, isError = false) {
        if (this.submitStatus) {
            this.submitStatus.textContent = message;
            this.submitStatus.className = isError ? 'error' : 'success';
        }
    }

    setSubmitButtonLoading(loading) {
        if (this.submitScoreBtn) {
            if (loading) {
                this.submitScoreBtn.disabled = true;
                this.submitScoreBtn.innerHTML = '<i class="fas fa-spinner fa-spin"></i> Submitting...';
            } else {
                this.submitScoreBtn.disabled = false;
                this.submitScoreBtn.innerHTML = '<i class="fas fa-trophy"></i> Submit Score';
            }
        }
    }

    disableScoreSubmission(pending = false) {
        if (this.submitScoreBtn) {
            this.submitScoreBtn.disabled = true;
            this.submitScoreBtn.innerHTML = pending
                ? '<i class="fas fa-check"></i> Saved on device'
                : '<i class="fas fa-check"></i> Submitted!';
        }
    }

    getPlayerName() {
        return this.playerNameInput ? this.playerNameInput.value.trim() : '';
    }

    savePlayerName(name) {
        localStorage.setItem('newtRescuePlayerName', name);
    }

    getLastGameData() {
        return this.lastGameData;
    }

    escapeHtml(text) {
        const div = document.createElement('div');
        div.textContent = text;
        return div.innerHTML;
    }

    onSubmitScore(callback) {
        if (this.submitScoreBtn) {
            this.submitScoreBtn.addEventListener('click', callback);
        }
    }

    onViewLeaderboard(callback) {
        if (this.leaderboardBtn) {
            this.leaderboardBtn.addEventListener('click', callback);
        }
        if (this.viewLeaderboardBtn) {
            this.viewLeaderboardBtn.addEventListener('click', callback);
        }
    }

    onCloseLeaderboard(callback) {
        if (this.closeLeaderboardBtn) {
            this.closeLeaderboardBtn.addEventListener('click', callback);
        }
    }

    getIsMobile() {
        return this.isMobile;
    }

    hapticLight() {
        return triggerVibration(HAPTIC_PATTERNS.tap);
    }

    hapticMedium() {
        return triggerVibration(HAPTIC_PATTERNS.toggle);
    }

    hapticHeavy() {
        return triggerVibration(50);
    }

    hapticQuickTurn() {
        return triggerVibration(HAPTIC_PATTERNS.quickTurn);
    }

    hapticNewtPickup(isBonus = false) {
        return triggerVibration(isBonus ? HAPTIC_PATTERNS.bonusNewtPickup : HAPTIC_PATTERNS.newtPickup);
    }

    hapticSuccess(isBonus = false) {
        return this.hapticNewtPickup(isBonus);
    }

    hapticWarning() {
        return triggerVibration(HAPTIC_PATTERNS.nearMiss);
    }

    hapticCarHit() {
        return triggerVibration(HAPTIC_PATTERNS.carHit);
    }

    hapticError() {
        return triggerVibration(HAPTIC_PATTERNS.gameOver);
    }

    stopHaptics() {
        return cancelVibration();
    }

    // Mobile onboarding
    showMobileOnboarding() {
        if (!this.isMobile || !this.isFirstPlay) return;

        const overlay = document.createElement('div');
        overlay.id = 'mobile-onboarding';
        overlay.innerHTML = `
            <div class="onboarding-content">
                <h2>Quick Guide</h2>
                <div class="onboarding-tips">
                    <div class="tip">
                        <div class="tip-icon"><i class="fas fa-person-walking"></i></div>
                        <div class="tip-text">
                            <strong>Move</strong>
                            <span>Drag the left stick to walk. Push farther to move faster.</span>
                        </div>
                    </div>
                    <div class="tip">
                        <div class="tip-icon"><i class="fas fa-eye"></i></div>
                        <div class="tip-text">
                            <strong>Look &amp; Turn</strong>
                            <span>Swipe on the right.<span class="portrait-only"> Hold the right stick to keep turning.</span> Tap 180° to check behind.</span>
                        </div>
                    </div>
                    <div class="tip">
                        <div class="tip-icon"><i class="fas fa-frog"></i></div>
                        <div class="tip-text">
                            <strong>Rescue Newts</strong>
                            <span>Walk over newts (+8% battery)</span>
                        </div>
                    </div>
                </div>
                <button id="onboarding-dismiss">Got it!</button>
            </div>
        `;
        document.body.appendChild(overlay);

        return new Promise(resolve => {
            const dismissBtn = document.getElementById('onboarding-dismiss');
            dismissBtn.addEventListener('click', () => {
                this.hapticLight();
                overlay.classList.add('fade-out');
                setTimeout(() => {
                    overlay.remove();
                    resolve();
                }, 300);
            }, { once: true });
            overlay.addEventListener('click', event => {
                if (event.target === overlay) dismissBtn.click();
            });
        });
    }

    markAsPlayed() {
        localStorage.setItem('newtRescuePlayed', 'true');
        this.isFirstPlay = false;
    }

    onStartClick(callback) {
        this.startButton.addEventListener('click', callback);
    }

    onRestartClick(callback) {
        this.restartButton.addEventListener('click', callback);
    }

    onFlashlightToggle(callback) {
        this.onFlashlightToggleCallback = callback;
    }

    onQuickTurn(callback) {
        this.onQuickTurnCallback = callback;
    }

    // Update flashlight button appearance
    updateFlashlightButton(isOn) {
        if (this.flashlightToggleBtn) {
            this.flashlightToggleBtn.setAttribute('aria-pressed', String(isOn));
            if (isOn) {
                this.flashlightToggleBtn.classList.remove('off');
                this.flashlightToggleBtn.innerHTML = '<i class="fas fa-lightbulb"></i><span class="btn-label">Light</span>';
            } else {
                this.flashlightToggleBtn.classList.add('off');
                this.flashlightToggleBtn.innerHTML = '<i class="far fa-lightbulb"></i><span class="btn-label">Off</span>';
            }
        }
    }
}
