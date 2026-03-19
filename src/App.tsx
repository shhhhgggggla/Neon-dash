/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useEffect, useRef, useState, useCallback } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import { Play, RotateCcw, Trophy, Volume2, VolumeX, Gamepad2 } from 'lucide-react';

// Constants
const GRAVITY = 1.0;
const JUMP_FORCE = -14;
const PLAYER_SIZE = 40;
const GROUND_Y = 400;
const ROTATION_SPEED = 0.15;

interface Level {
  id: string;
  name: string;
  description: string;
  initialSpeed: number;
  maxSpeed: number;
  minGap: number;
  maxGap: number;
  color: string;
  accent: string;
}

const LEVELS: Level[] = [
  {
    id: 'plains',
    name: 'Neon Plains',
    description: 'A gentle introduction. Use Jump Orbs (Yellow) to clear triple spikes!',
    initialSpeed: 4,
    maxSpeed: 12, // Increased from 7
    minGap: 450,
    maxGap: 650,
    color: '#00ffcc',
    accent: '#00ffcc',
  },
  {
    id: 'city',
    name: 'Cyber City',
    description: 'The urban rush. Hit orbs mid-air to stay alive!',
    initialSpeed: 7,
    maxSpeed: 18, // Increased from 13
    minGap: 300,
    maxGap: 450,
    color: '#3399ff',
    accent: '#3399ff',
  },
  {
    id: 'void',
    name: 'The Void',
    description: 'Extreme speed. Master the orbs or perish in the void.',
    initialSpeed: 10,
    maxSpeed: 25, // Increased from 20
    minGap: 200,
    maxGap: 350,
    color: '#ff3366',
    accent: '#ff3366',
  }
];

const ICONS = [
  { id: 'default', name: 'Classic' },
  { id: 'skull', name: 'Skull' },
  { id: 'cross', name: 'Cross' },
  { id: 'diamond', name: 'Diamond' },
  { id: 'star', name: 'Star' },
];

interface TrailPoint {
  x: number;
  y: number;
  opacity: number;
}

// Sound Manager using Web Audio API
class SoundManager {
  private ctx: AudioContext | null = null;
  private muted: boolean = false;

  constructor() {
    try {
      this.ctx = new (window.AudioContext || (window as any).webkitAudioContext)();
    } catch (e) {
      console.error('Web Audio API not supported');
    }
  }

  setMuted(muted: boolean) {
    this.muted = muted;
  }

  private resume() {
    if (this.ctx?.state === 'suspended') {
      this.ctx.resume();
    }
  }

  playJump() {
    if (!this.ctx || this.muted) return;
    this.resume();
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(150, this.ctx.currentTime);
    osc.frequency.exponentialRampToValueAtTime(600, this.ctx.currentTime + 0.1);
    gain.gain.setValueAtTime(0.1, this.ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.01, this.ctx.currentTime + 0.1);
    osc.connect(gain);
    gain.connect(this.ctx.destination);
    osc.start();
    osc.stop(this.ctx.currentTime + 0.1);
  }

  playCrash() {
    if (!this.ctx || this.muted) return;
    this.resume();
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(100, this.ctx.currentTime);
    osc.frequency.linearRampToValueAtTime(20, this.ctx.currentTime + 0.3);
    gain.gain.setValueAtTime(0.2, this.ctx.currentTime);
    gain.gain.linearRampToValueAtTime(0.01, this.ctx.currentTime + 0.3);
    osc.connect(gain);
    gain.connect(this.ctx.destination);
    osc.start();
    osc.stop(this.ctx.currentTime + 0.3);
  }

  playScore() {
    if (!this.ctx || this.muted) return;
    this.resume();
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(800, this.ctx.currentTime);
    osc.frequency.exponentialRampToValueAtTime(1200, this.ctx.currentTime + 0.05);
    gain.gain.setValueAtTime(0.05, this.ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.01, this.ctx.currentTime + 0.1);
    osc.connect(gain);
    gain.connect(this.ctx.destination);
    osc.start();
    osc.stop(this.ctx.currentTime + 0.1);
  }
}

const soundManager = new SoundManager();

type GameMode = 'cube' | 'ship';

interface Obstacle {
  x: number;
  y: number;
  width: number;
  height: number;
  type: 'spike' | 'block' | 'portal' | 'orb';
  targetMode?: GameMode;
  isUsed?: boolean;
}

export default function App() {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [gameState, setGameState] = useState<'start' | 'playing' | 'gameover'>('start');
  const [score, setScore] = useState(0);
  const [highScore, setHighScore] = useState(0);
  const [isMuted, setIsMuted] = useState(false);
  const [shake, setShake] = useState(0);
  const [selectedLevel, setSelectedLevel] = useState<Level>(LEVELS[0]);
  const [showSpeedUp, setShowSpeedUp] = useState(false);
  const [selectedIcon, setSelectedIcon] = useState(ICONS[0].id);
  const [isIconSelectOpen, setIsIconSelectOpen] = useState(false);
  
  // Game state refs to avoid re-renders in loop
  const playerRef = useRef({
    y: GROUND_Y - PLAYER_SIZE,
    vy: 0,
    rotation: 0,
    isGrounded: true,
    trail: [] as TrailPoint[],
    lastJumpPress: 0, // For input buffering
    lastGroundedTime: Date.now(), // For coyote time
    isJumpHeld: false, // For hold-to-jump
    gameMode: 'cube' as GameMode,
    lastOrbJumpTime: 0,
  });
  
  const obstaclesRef = useRef<Obstacle[]>([]);
  const starsRef = useRef<{ x: number; y: number; size: number; speed: number }[]>([]);
  const frameRef = useRef<number>(0);
  const lastObstacleX = useRef<number>(800);
  const scoreRef = useRef(0);
  const scrollSpeedRef = useRef(LEVELS[0].initialSpeed);
  const lastSpeedTierRef = useRef(0);

  const resetGame = () => {
    playerRef.current = {
      y: GROUND_Y - PLAYER_SIZE,
      vy: 0,
      rotation: 0,
      isGrounded: true,
      trail: [],
      lastJumpPress: 0,
      lastGroundedTime: Date.now(),
      isJumpHeld: playerRef.current.isJumpHeld, // Preserve hold state
      gameMode: 'cube',
      lastOrbJumpTime: 0,
    };
    obstaclesRef.current = [];
    
    // Initialize stars
    starsRef.current = Array.from({ length: 100 }, () => ({
      x: Math.random() * 800,
      y: Math.random() * GROUND_Y,
      size: Math.random() * 2 + 1,
      speed: Math.random() * 0.5 + 0.1,
    }));

    frameRef.current = 0;
    lastObstacleX.current = 800;
    scoreRef.current = 0;
    scrollSpeedRef.current = selectedLevel.initialSpeed;
    lastSpeedTierRef.current = Math.floor(selectedLevel.initialSpeed);
    setScore(0);
    setShake(0);
    setShowSpeedUp(false);
    setGameState('playing');
  };

  const goToMenu = (e: React.MouseEvent) => {
    e.stopPropagation();
    setGameState('start');
  };

  const jump = useCallback(() => {
    const now = Date.now();
    playerRef.current.lastJumpPress = now;
    
    // Immediate jump if grounded or in coyote time
    const isCoyoteTime = now - playerRef.current.lastGroundedTime < 100;
    
    if (playerRef.current.isGrounded || isCoyoteTime) {
      playerRef.current.vy = JUMP_FORCE;
      playerRef.current.isGrounded = false;
      playerRef.current.lastJumpPress = 0; // Clear buffer
      playerRef.current.lastGroundedTime = 0; // Clear coyote
      soundManager.playJump();
    }
  }, []);

  const toggleMute = (e: React.MouseEvent) => {
    e.stopPropagation();
    const newMuted = !isMuted;
    setIsMuted(newMuted);
    soundManager.setMuted(newMuted);
  };

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.code === 'Space' || e.code === 'ArrowUp') {
        playerRef.current.isJumpHeld = true;
        if (gameState === 'playing') jump();
        else if (gameState !== 'playing') resetGame();
      }
    };

    const handleKeyUp = (e: KeyboardEvent) => {
      if (e.code === 'Space' || e.code === 'ArrowUp') {
        playerRef.current.isJumpHeld = false;
      }
    };

    const handlePointerDown = (e: PointerEvent) => {
      // Don't trigger game actions if clicking UI buttons
      if ((e.target as HTMLElement).closest('button')) return;
      
      playerRef.current.isJumpHeld = true;
      if (gameState === 'playing') jump();
      else if (gameState !== 'playing') resetGame();
    };

    const handlePointerUp = () => {
      playerRef.current.isJumpHeld = false;
    };

    window.addEventListener('keydown', handleKeyDown);
    window.addEventListener('keyup', handleKeyUp);
    window.addEventListener('pointerdown', handlePointerDown);
    window.addEventListener('pointerup', handlePointerUp);
    window.addEventListener('pointercancel', handlePointerUp);
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
      window.removeEventListener('keyup', handleKeyUp);
      window.removeEventListener('pointerdown', handlePointerDown);
      window.removeEventListener('pointerup', handlePointerUp);
      window.removeEventListener('pointercancel', handlePointerUp);
    };
  }, [gameState, jump]);

  useEffect(() => {
    let active = true;
    if (gameState !== 'playing') return;

    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const loop = () => {
      if (!active) return;
      
      // Speed scaling
      const targetSpeed = Math.min(
        selectedLevel.maxSpeed,
        selectedLevel.initialSpeed + (scoreRef.current * 0.25) // Increased scaling factor
      );
      
      // Check for speed tier increase
      if (Math.floor(targetSpeed) > lastSpeedTierRef.current) {
        lastSpeedTierRef.current = Math.floor(targetSpeed);
        setShowSpeedUp(true);
        setTimeout(() => setShowSpeedUp(false), 1000);
      }
      
      scrollSpeedRef.current = targetSpeed;

      // Clear canvas
      ctx.fillStyle = '#050505';
      ctx.fillRect(0, 0, canvas.width, canvas.height);

      ctx.save();
      // Screen shake
      if (shake > 0) {
        const dx = (Math.random() - 0.5) * shake;
        const dy = (Math.random() - 0.5) * shake;
        ctx.translate(dx, dy);
        setShake(prev => Math.max(0, prev - 1));
      }

      // Draw Stars (Parallax)
      ctx.fillStyle = 'rgba(255, 255, 255, 0.3)';
      starsRef.current.forEach(star => {
        star.x -= star.speed * (scrollSpeedRef.current * 0.2);
        if (star.x < 0) star.x = canvas.width;
        ctx.beginPath();
        ctx.arc(star.x, star.y, star.size, 0, Math.PI * 2);
        ctx.fill();
      });

      // Draw Background Grid
      ctx.strokeStyle = `${selectedLevel.color}10`;
      ctx.lineWidth = 1;
      const gridOffset = (frameRef.current * scrollSpeedRef.current) % 40;
      for (let x = -gridOffset; x < canvas.width; x += 40) {
        ctx.beginPath();
        ctx.moveTo(x, 0);
        ctx.lineTo(x, GROUND_Y);
        ctx.stroke();
      }
      for (let y = 0; y < GROUND_Y; y += 40) {
        ctx.beginPath();
        ctx.moveTo(0, y);
        ctx.lineTo(canvas.width, y);
        ctx.stroke();
      }

      // Draw Ground
      ctx.fillStyle = '#111';
      ctx.fillRect(0, GROUND_Y, canvas.width, canvas.height - GROUND_Y);
      ctx.strokeStyle = selectedLevel.color;
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.moveTo(0, GROUND_Y);
      ctx.lineTo(canvas.width, GROUND_Y);
      ctx.stroke();

      // Update Player
      const player = playerRef.current;
      
      if (player.gameMode === 'cube') {
        player.vy += GRAVITY;
        player.y += player.vy;

        if (player.y + PLAYER_SIZE >= GROUND_Y) {
          player.y = GROUND_Y - PLAYER_SIZE;
          player.vy = 0;
          player.isGrounded = true;
          player.lastGroundedTime = Date.now();
          
          // Input buffering OR holding: check if user wants to jump
          if (player.isJumpHeld || Date.now() - player.lastJumpPress < 150) {
            player.vy = JUMP_FORCE;
            player.isGrounded = false;
            player.lastJumpPress = 0;
            soundManager.playJump();
          }
          
          // Snap rotation to nearest 90 degrees when landing
          player.rotation = Math.round(player.rotation / (Math.PI / 2)) * (Math.PI / 2);
        } else {
          player.rotation += ROTATION_SPEED;
        }
      } else {
        // Ship physics
        const shipGravity = 0.4;
        const shipLift = -0.8;
        
        if (player.isJumpHeld) {
          player.vy += shipLift;
        } else {
          player.vy += shipGravity;
        }
        
        // Clamp velocity
        player.vy = Math.max(-8, Math.min(8, player.vy));
        player.y += player.vy;
        
        // Clamp position
        if (player.y < 0) {
          player.y = 0;
          player.vy = 0;
        }
        if (player.y + PLAYER_SIZE > GROUND_Y) {
          player.y = GROUND_Y - PLAYER_SIZE;
          player.vy = 0;
        }
        
        // Tilt based on velocity
        player.rotation = player.vy * 0.05;
      }

      // Update Trail
      player.trail.push({ x: 100, y: player.y, opacity: 0.5 });
      if (player.trail.length > 10) player.trail.shift();
      
      // Draw Trail
      player.trail.forEach((p, i) => {
        p.opacity -= 0.05;
        ctx.fillStyle = `${selectedLevel.color}${Math.floor(p.opacity * 255).toString(16).padStart(2, '0')}`;
        const trailHeight = PLAYER_SIZE * 0.4; // Thinner trail
        ctx.fillRect(p.x - (10 - i) * scrollSpeedRef.current, p.y + (PLAYER_SIZE - trailHeight) / 2, PLAYER_SIZE, trailHeight);
      });

      // Draw Player
      ctx.save();
      ctx.translate(100 + PLAYER_SIZE / 2, player.y + PLAYER_SIZE / 2);
      ctx.rotate(player.rotation);
      
      if (player.gameMode === 'cube') {
        // Player body
        ctx.fillStyle = selectedLevel.color;
        ctx.fillRect(-PLAYER_SIZE / 2, -PLAYER_SIZE / 2, PLAYER_SIZE, PLAYER_SIZE);
        
        // Icon pattern
        ctx.strokeStyle = '#000';
        ctx.lineWidth = 2;
        ctx.strokeRect(-PLAYER_SIZE / 2 + 5, -PLAYER_SIZE / 2 + 5, PLAYER_SIZE - 10, PLAYER_SIZE - 10);
        
        if (selectedIcon === 'skull') {
          ctx.fillStyle = '#000';
          ctx.fillRect(-10, -10, 8, 8);
          ctx.fillRect(2, -10, 8, 8);
          ctx.fillRect(-6, 2, 12, 6);
        } else if (selectedIcon === 'cross') {
          ctx.fillStyle = '#000';
          ctx.fillRect(-2, -12, 4, 24);
          ctx.fillRect(-12, -2, 24, 4);
        } else if (selectedIcon === 'diamond') {
          ctx.fillStyle = '#000';
          ctx.beginPath();
          ctx.moveTo(0, -12);
          ctx.lineTo(12, 0);
          ctx.lineTo(0, 12);
          ctx.lineTo(-12, 0);
          ctx.closePath();
          ctx.fill();
        } else if (selectedIcon === 'star') {
          ctx.fillStyle = '#000';
          ctx.beginPath();
          for (let i = 0; i < 5; i++) {
            const angle = (i * 0.8 - 0.5) * Math.PI;
            ctx.lineTo(Math.cos(angle) * 12, Math.sin(angle) * 12);
            const innerAngle = (i * 0.8 - 0.1) * Math.PI;
            ctx.lineTo(Math.cos(innerAngle) * 6, Math.sin(innerAngle) * 6);
          }
          ctx.closePath();
          ctx.fill();
        } else {
          // Default face
          ctx.fillStyle = '#000';
          ctx.fillRect(-10, -10, 5, 5);
          ctx.fillRect(5, -10, 5, 5);
          ctx.fillRect(-5, 5, 10, 3);
        }
      } else {
        // Ship body (more aerodynamic shape)
        ctx.fillStyle = selectedLevel.color;
        ctx.beginPath();
        ctx.moveTo(-PLAYER_SIZE / 2, -PLAYER_SIZE / 4);
        ctx.lineTo(PLAYER_SIZE / 2, 0);
        ctx.lineTo(-PLAYER_SIZE / 2, PLAYER_SIZE / 4);
        ctx.lineTo(-PLAYER_SIZE / 3, 0);
        ctx.closePath();
        ctx.fill();
        
        // Ship wing
        ctx.fillStyle = '#fff';
        ctx.beginPath();
        ctx.moveTo(-PLAYER_SIZE / 4, -PLAYER_SIZE / 2);
        ctx.lineTo(0, -PLAYER_SIZE / 4);
        ctx.lineTo(-PLAYER_SIZE / 2, -PLAYER_SIZE / 4);
        ctx.closePath();
        ctx.fill();
        
        // Ship eye
        ctx.fillStyle = '#000';
        ctx.fillRect(PLAYER_SIZE / 6, -2, 4, 4);
      }
      
      ctx.restore();

      // Update & Draw Obstacles
      if (lastObstacleX.current < canvas.width + 200) {
        const rand = Math.random();
        let type: 'spike' | 'block' | 'portal' = 'spike';
        let y = GROUND_Y - 40;
        let targetMode: GameMode | undefined;
        
        // Portal spawning logic
        const portalChance = 0.1;
        if (rand < portalChance) {
          type = 'portal';
          targetMode = player.gameMode === 'cube' ? 'ship' : 'cube';
          y = GROUND_Y - 150; // Portals are higher up
        } else if (rand > 0.8) {
          type = 'block';
          y = GROUND_Y - 40;
        } else if (rand > 0.7 && player.gameMode === 'cube') {
          // Triple spike (impossible without orb or perfect timing)
          const spikeX = lastObstacleX.current + 400;
          obstaclesRef.current.push({ x: spikeX, y: GROUND_Y - 40, width: 40, height: 40, type: 'spike' });
          obstaclesRef.current.push({ x: spikeX + 40, y: GROUND_Y - 40, width: 40, height: 40, type: 'spike' });
          obstaclesRef.current.push({ x: spikeX + 80, y: GROUND_Y - 40, width: 40, height: 40, type: 'spike' });
          
          // Add jump orb above triple spike
          obstaclesRef.current.push({ x: spikeX + 40, y: GROUND_Y - 120, width: 30, height: 30, type: 'orb' });
          
          lastObstacleX.current = spikeX + 80;
        } else if (rand > 0.6 && player.gameMode === 'cube') {
          // Double spike
          const spikeX = lastObstacleX.current + 400;
          obstaclesRef.current.push({ x: spikeX, y: GROUND_Y - 40, width: 40, height: 40, type: 'spike' });
          obstaclesRef.current.push({ x: spikeX + 40, y: GROUND_Y - 40, width: 40, height: 40, type: 'spike' });
          lastObstacleX.current = spikeX + 40;
        } else {
          const gap = selectedLevel.minGap + Math.random() * (selectedLevel.maxGap - selectedLevel.minGap);
          const newX = lastObstacleX.current + gap;
          
          const width = (type as string) === 'portal' ? 60 : 40;
          const height = (type as string) === 'portal' ? 120 : 40;
          
          obstaclesRef.current.push({
            x: newX,
            y,
            width,
            height,
            type,
            targetMode
          });
          lastObstacleX.current = newX;
        }
      }

      for (let i = obstaclesRef.current.length - 1; i >= 0; i--) {
        const obs = obstaclesRef.current[i];
        obs.x -= scrollSpeedRef.current;

        if (obs.type === 'spike') {
          ctx.fillStyle = '#ff3366';
          ctx.beginPath();
          ctx.moveTo(obs.x, GROUND_Y);
          ctx.lineTo(obs.x + obs.width / 2, obs.y);
          ctx.lineTo(obs.x + obs.width, GROUND_Y);
          ctx.fill();
          
          // Collision detection for spike
          if (
            100 < obs.x + obs.width - 5 &&
            100 + PLAYER_SIZE > obs.x + 5 &&
            player.y + PLAYER_SIZE > obs.y + 10
          ) {
            soundManager.playCrash();
            setShake(10);
            setGameState('gameover');
          }
        } else if (obs.type === 'block') {
          ctx.fillStyle = '#3399ff';
          ctx.fillRect(obs.x, obs.y, obs.width, obs.height);
          ctx.strokeStyle = '#fff';
          ctx.lineWidth = 2;
          ctx.strokeRect(obs.x + 4, obs.y + 4, obs.width - 8, obs.height - 8);

          // Collision detection for block
          const px = 100;
          const py = player.y;
          
          if (
            px < obs.x + obs.width &&
            px + PLAYER_SIZE > obs.x &&
            py < obs.y + obs.height &&
            py + PLAYER_SIZE > obs.y
          ) {
            // Check if landing on top
            if (py + PLAYER_SIZE - player.vy <= obs.y) {
              player.y = obs.y - PLAYER_SIZE;
              player.vy = 0;
              player.isGrounded = true;
              player.lastGroundedTime = Date.now();
              
              // Input buffering OR holding for blocks
              if (player.isJumpHeld || Date.now() - player.lastJumpPress < 150) {
                player.vy = JUMP_FORCE;
                player.isGrounded = false;
                player.lastJumpPress = 0;
                soundManager.playJump();
              }
              
              player.rotation = Math.round(player.rotation / (Math.PI / 2)) * (Math.PI / 2);
            } else {
              soundManager.playCrash();
              setShake(10);
              setGameState('gameover');
            }
          }
        } else if (obs.type === 'portal') {
          const portalColor = obs.targetMode === 'ship' ? '#ff9900' : '#00ccff';
          ctx.strokeStyle = portalColor;
          ctx.lineWidth = 4;
          ctx.setLineDash([10, 5]);
          ctx.lineDashOffset = -frameRef.current * 2;
          ctx.beginPath();
          ctx.ellipse(obs.x + obs.width / 2, obs.y + obs.height / 2, obs.width / 2, obs.height / 2, 0, 0, Math.PI * 2);
          ctx.stroke();
          
          // Portal glow
          ctx.shadowBlur = 15;
          ctx.shadowColor = portalColor;
          ctx.stroke();
          ctx.shadowBlur = 0;
          ctx.setLineDash([]);

          // Collision detection for portal
          const px = 100;
          const py = player.y;
          
          if (
            px < obs.x + obs.width &&
            px + PLAYER_SIZE > obs.x &&
            py < obs.y + obs.height &&
            py + PLAYER_SIZE > obs.y
          ) {
            if (obs.targetMode && player.gameMode !== obs.targetMode) {
              player.gameMode = obs.targetMode;
              setShake(10);
              // Remove portal so it doesn't trigger multiple times
              obstaclesRef.current.splice(i, 1);
              continue;
            }
          }
        } else if (obs.type === 'orb') {
          // Draw Orb
          const orbColor = obs.isUsed ? '#333' : '#ffff00'; // Darker if used
          ctx.fillStyle = orbColor;
          ctx.beginPath();
          ctx.arc(obs.x + obs.width / 2, obs.y + obs.height / 2, obs.width / 2, 0, Math.PI * 2);
          ctx.fill();
          
          if (!obs.isUsed) {
            // Orb glow
            ctx.shadowBlur = 15;
            ctx.shadowColor = orbColor;
            ctx.stroke();
            ctx.shadowBlur = 0;
            
            // Pulse effect
            const pulse = Math.sin(frameRef.current * 0.1) * 5;
            ctx.strokeStyle = '#fff';
            ctx.lineWidth = 2;
            ctx.beginPath();
            ctx.arc(obs.x + obs.width / 2, obs.y + obs.height / 2, obs.width / 2 + pulse, 0, Math.PI * 2);
            ctx.stroke();
          }

          // Interaction detection for orb
          const px = 100 + PLAYER_SIZE / 2;
          const py = player.y + PLAYER_SIZE / 2;
          const ox = obs.x + obs.width / 2;
          const oy = obs.y + obs.height / 2;
          const dist = Math.sqrt((px - ox) ** 2 + (py - oy) ** 2);
          
          const interactionRadius = 60;
          
          if (dist < interactionRadius && !obs.isUsed) {
            // Trigger orb if jump is pressed or held
            const now = Date.now();
            if (player.isJumpHeld || now - player.lastJumpPress < 150) {
              // Only trigger if we haven't just triggered an orb (prevent double triggering)
              if (now - player.lastOrbJumpTime > 200) {
                player.vy = JUMP_FORCE * 1.2; // Stronger jump from orb
                player.isGrounded = false;
                player.lastOrbJumpTime = now;
                player.lastJumpPress = 0; // Consume the jump press
                obs.isUsed = true;
                soundManager.playJump();
                setShake(5);
              }
            }
          }
        }

        if (obs.x + obs.width < 0) {
          obstaclesRef.current.splice(i, 1);
          scoreRef.current += 1;
          soundManager.playScore();
          setScore(scoreRef.current);
        }
      }

      frameRef.current++;
      lastObstacleX.current -= scrollSpeedRef.current;
      
      ctx.restore();

      if (gameState === 'playing') {
        requestAnimationFrame(loop);
      }
    };

    requestAnimationFrame(loop);
    return () => { active = false; };
  }, [gameState]);

  useEffect(() => {
    if (score > highScore) {
      setHighScore(score);
    }
  }, [score, highScore]);

  return (
    <div className="relative w-full h-screen flex items-center justify-center bg-[#0a0a0a] overflow-hidden select-none touch-none">
      <canvas
        ref={canvasRef}
        width={800}
        height={600}
        className="max-w-full max-h-full border-b-4 shadow-2xl touch-none"
        style={{ borderColor: selectedLevel.color, boxShadow: `0 20px 50px -12px ${selectedLevel.color}20` }}
      />

      {/* Mute Toggle */}
      <div className="absolute top-6 right-6 flex gap-3 z-50">
        <button
          onClick={() => setIsIconSelectOpen(true)}
          className="p-3 bg-white/5 border border-white/10 rounded-full text-white/60 hover:bg-white/10 transition-all"
          style={{ color: selectedLevel.color }}
          title="Change Icon"
        >
          <Gamepad2 size={20} />
        </button>
        <button
          onClick={toggleMute}
          className="mute-btn p-3 bg-white/5 border border-white/10 rounded-full text-white/60 hover:bg-white/10 transition-all"
          style={{ color: selectedLevel.color }}
          title={isMuted ? "Unmute" : "Mute"}
        >
          {isMuted ? <VolumeX size={20} /> : <Volume2 size={20} />}
        </button>
      </div>

      {/* UI Overlays */}
      <AnimatePresence>
        {gameState === 'start' && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="absolute inset-0 flex flex-col items-center justify-center bg-[#050505] overflow-hidden"
          >
            {/* Animated Background for Menu */}
            <div className="absolute inset-0 opacity-20">
              <div className="absolute inset-0" style={{ 
                backgroundImage: `linear-gradient(${selectedLevel.color}20 1px, transparent 1px), linear-gradient(90deg, ${selectedLevel.color}20 1px, transparent 1px)`,
                backgroundSize: '40px 40px',
                animation: 'scroll 20s linear infinite'
              }} />
            </div>

            <motion.div
              initial={{ y: 20, opacity: 0 }}
              animate={{ y: 0, opacity: 1 }}
              className="relative z-10 flex flex-col items-center w-full max-w-4xl px-8"
            >
              <h1 className="text-8xl font-black mb-2 tracking-tighter italic text-white drop-shadow-[0_0_30px_rgba(255,255,255,0.3)]">
                NEON<span style={{ color: selectedLevel.color }}>DASH</span>
              </h1>
              <p className="text-white/30 mb-16 font-mono uppercase tracking-[0.5em] text-[10px]">
                The Ultimate Rhythm Challenge
              </p>

              <div className="grid grid-cols-3 gap-6 w-full mb-16">
                {LEVELS.map((level) => (
                  <button
                    key={level.id}
                    onClick={(e) => {
                      e.stopPropagation();
                      setSelectedLevel(level);
                    }}
                    className={`group relative flex flex-col items-center gap-4 p-8 border-2 transition-all duration-500 ${
                      selectedLevel.id === level.id
                        ? 'bg-white/5 border-white/40 scale-105'
                        : 'bg-black/40 border-white/5 hover:border-white/20'
                    }`}
                  >
                    <div 
                      className="w-16 h-16 rounded-sm rotate-45 transition-transform duration-500 group-hover:rotate-[225deg]"
                      style={{ 
                        backgroundColor: level.color, 
                        boxShadow: selectedLevel.id === level.id ? `0 0 30px ${level.color}60` : 'none' 
                      }}
                    />
                    <div className="text-center">
                      <span className={`block font-black text-sm uppercase tracking-widest mb-1 ${selectedLevel.id === level.id ? 'text-white' : 'text-white/40'}`}>
                        {level.name}
                      </span>
                      <div className="flex gap-1 justify-center">
                        {Array.from({ length: level.id === 'plains' ? 1 : level.id === 'city' ? 2 : 3 }).map((_, i) => (
                          <div key={i} className="w-1 h-1 rounded-full" style={{ backgroundColor: level.color }} />
                        ))}
                      </div>
                    </div>
                    {selectedLevel.id === level.id && (
                      <motion.div 
                        layoutId="active-glow"
                        className="absolute -inset-1 blur-xl -z-10 opacity-30"
                        style={{ backgroundColor: level.color }}
                      />
                    )}
                  </button>
                ))}
              </div>

              <div className="text-center mb-16 h-12">
                <motion.p 
                  key={selectedLevel.id}
                  initial={{ opacity: 0, y: 10 }}
                  animate={{ opacity: 1, y: 0 }}
                  className="text-white/50 font-mono text-[11px] uppercase tracking-[0.2em] max-w-xl leading-relaxed"
                >
                  {selectedLevel.description}
                </motion.p>
              </div>

              <button
                onClick={resetGame}
                className="group relative px-24 py-6 bg-transparent border-2 font-black text-2xl uppercase tracking-[0.3em] transition-all duration-500 overflow-hidden"
                style={{ borderColor: selectedLevel.color, color: selectedLevel.color }}
              >
                <span className="relative z-10 flex items-center gap-4">
                  <Play fill="currentColor" size={32} /> Play Level
                </span>
                <div 
                  className="absolute inset-0 translate-y-full group-hover:translate-y-0 transition-transform duration-500"
                  style={{ backgroundColor: selectedLevel.color }}
                />
                <style>{`
                  .group:hover span { color: black !important; }
                  @keyframes scroll {
                    from { background-position: 0 0; }
                    to { background-position: 400px 400px; }
                  }
                `}</style>
              </button>
            </motion.div>
          </motion.div>
        )}

        {gameState === 'gameover' && (
          <motion.div
            initial={{ opacity: 0, y: 20 }}
            animate={{ opacity: 1, y: 0 }}
            className="absolute inset-0 flex flex-col items-center justify-center bg-black/80 backdrop-blur-md"
          >
            <h2 className="text-6xl font-black text-[#ff3366] mb-8 italic tracking-tighter">
              CRASHED!
            </h2>
            
            <div className="flex gap-12 mb-12">
              <div className="text-center">
                <p className="text-white/40 text-xs uppercase tracking-widest mb-1">Score</p>
                <p className="text-4xl font-mono font-bold text-white">{score}</p>
              </div>
              <div className="text-center">
                <p className="text-white/40 text-xs uppercase tracking-widest mb-1">Best</p>
                <p className="text-4xl font-mono font-bold" style={{ color: selectedLevel.color }}>{highScore}</p>
              </div>
            </div>

            <div className="flex gap-4">
              <button
                onClick={resetGame}
                className="flex items-center gap-3 px-10 py-4 text-white font-bold text-lg uppercase tracking-widest hover:scale-105 active:scale-95 transition-transform"
                style={{ backgroundColor: selectedLevel.color }}
              >
                <RotateCcw size={24} /> Try Again
              </button>
              <button
                onClick={goToMenu}
                className="flex items-center gap-3 px-10 py-4 bg-white/10 text-white font-bold text-lg uppercase tracking-widest hover:bg-white/20 transition-all"
              >
                Menu
              </button>
            </div>
          </motion.div>
        )}

        {isIconSelectOpen && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="absolute inset-0 flex items-center justify-center bg-black/90 z-[100] backdrop-blur-sm"
          >
            <motion.div
              initial={{ scale: 0.9, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              className="bg-[#111] border-2 p-12 max-w-2xl w-full mx-4"
              style={{ borderColor: selectedLevel.color }}
            >
              <div className="flex justify-between items-center mb-12">
                <h2 className="text-4xl font-black uppercase tracking-tighter italic text-white">
                  SELECT <span style={{ color: selectedLevel.color }}>ICON</span>
                </h2>
                <button 
                  onClick={() => setIsIconSelectOpen(false)}
                  className="text-white/40 hover:text-white transition-colors uppercase font-mono text-xs tracking-widest"
                >
                  Close
                </button>
              </div>

              <div className="grid grid-cols-3 gap-6">
                {ICONS.map((icon) => (
                  <button
                    key={icon.id}
                    onClick={() => {
                      setSelectedIcon(icon.id);
                      setIsIconSelectOpen(false);
                    }}
                    className={`group relative flex flex-col items-center gap-4 p-8 border-2 transition-all duration-300 ${
                      selectedIcon === icon.id
                        ? 'bg-white/5 border-white/40 scale-105'
                        : 'bg-black/40 border-white/5 hover:border-white/20'
                    }`}
                  >
                    <div 
                      className="w-12 h-12 flex items-center justify-center"
                      style={{ color: selectedLevel.color }}
                    >
                      {/* Preview Icon */}
                      <div className="w-10 h-10 border-2 border-current relative">
                        {icon.id === 'skull' && (
                          <div className="absolute inset-0 flex flex-col items-center justify-center gap-1">
                            <div className="flex gap-1"><div className="w-2 h-2 bg-current"/><div className="w-2 h-2 bg-current"/></div>
                            <div className="w-4 h-2 bg-current"/>
                          </div>
                        )}
                        {icon.id === 'cross' && (
                          <div className="absolute inset-0 flex items-center justify-center">
                            <div className="w-1 h-6 bg-current absolute"/><div className="w-6 h-1 bg-current absolute"/>
                          </div>
                        )}
                        {icon.id === 'diamond' && (
                          <div className="w-5 h-5 bg-current rotate-45"/>
                        )}
                        {icon.id === 'star' && (
                          <div className="text-xl">★</div>
                        )}
                        {icon.id === 'default' && (
                          <div className="absolute inset-0 flex flex-col items-center justify-center gap-1">
                            <div className="flex gap-2"><div className="w-1 h-1 bg-current"/><div className="w-1 h-1 bg-current"/></div>
                            <div className="w-3 h-0.5 bg-current"/>
                          </div>
                        )}
                      </div>
                    </div>
                    <span className={`text-[10px] font-mono uppercase tracking-widest ${selectedIcon === icon.id ? 'text-white' : 'text-white/40'}`}>
                      {icon.name}
                    </span>
                  </button>
                ))}
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* In-game HUD */}
      {gameState === 'playing' && (
        <div className="absolute top-8 left-0 w-full flex justify-between px-12 pointer-events-none">
          <div className="flex flex-col">
            <span className="text-white/40 text-[10px] uppercase tracking-[0.2em] font-bold">Score</span>
            <span className="text-4xl font-mono font-bold text-white">{score}</span>
            <AnimatePresence>
              {showSpeedUp && (
                <motion.span
                  initial={{ opacity: 0, x: -20 }}
                  animate={{ opacity: 1, x: 0 }}
                  exit={{ opacity: 0, x: 20 }}
                  className="text-[10px] uppercase tracking-[0.3em] font-black mt-1"
                  style={{ color: selectedLevel.color }}
                >
                  Speed Up!
                </motion.span>
              )}
            </AnimatePresence>
          </div>
          <div className="flex flex-col items-end">
            <span className="text-white/40 text-[10px] uppercase tracking-[0.2em] font-bold">Speed</span>
            <span className="text-xl font-mono font-bold text-white uppercase">{(scrollSpeedRef.current * 10).toFixed(0)}<span className="text-[10px] ml-1 opacity-50">km/h</span></span>
          </div>
          <div className="flex flex-col items-end">
            <span className="text-white/40 text-[10px] uppercase tracking-[0.2em] font-bold">Level</span>
            <span className="text-xl font-mono font-bold uppercase" style={{ color: selectedLevel.color }}>{selectedLevel.name}</span>
          </div>
          <div className="flex flex-col items-end">
            <span className="text-white/40 text-[10px] uppercase tracking-[0.2em] font-bold">Best</span>
            <span className="text-4xl font-mono font-bold" style={{ color: selectedLevel.color }}>{highScore}</span>
          </div>
        </div>
      )}
      
      {/* Decorative corners */}
      <div className="absolute top-4 left-4 w-12 h-12 border-t-2 border-l-2 border-white/10 pointer-events-none" />
      <div className="absolute top-4 right-4 w-12 h-12 border-t-2 border-r-2 border-white/10 pointer-events-none" />
      <div className="absolute bottom-4 left-4 w-12 h-12 border-b-2 border-l-2 border-white/10 pointer-events-none" />
      <div className="absolute bottom-4 right-4 w-12 h-12 border-b-2 border-r-2 border-white/10 pointer-events-none" />
    </div>
  );
}
