import { getActorAbility, hasInteractionTag } from '../core/actor-abilities.js';
import { getObjectSpec } from '../core/object-catalog.js';
import { isGameplayActive } from './game-state.js';

/** Main fixed-step game loop. Combat and possession rules are injected from game-combat.js. */
const PLAYER_ACCELERATION = 0.75;
const PLAYER_DECELERATION = 1.05;
const BOSS_ROOM_ENTRY_GRACE_FRAMES = 120; // 2 seconds at 60 FPS.

/** Move a scalar velocity toward its target without an instantaneous speed change. */
export function approachPlayerVelocity(current, target) {
  const step = Math.abs(target) < 0.0001 ? PLAYER_DECELERATION : PLAYER_ACCELERATION;
  if (current < target) return Math.min(target, current + step);
  if (current > target) return Math.max(target, current - step);
  return target;
}

/** Move a 2D velocity vector toward its target while keeping acceleration direction-independent. */
export function approachPlayerVector(vx, vy, targetX, targetY) {
  const dx = targetX - vx;
  const dy = targetY - vy;
  const distance = Math.hypot(dx, dy);
  if (distance < 0.0001) return { vx: targetX, vy: targetY };
  const targetSpeed = Math.hypot(targetX, targetY);
  const step = targetSpeed < 0.0001 ? PLAYER_DECELERATION : PLAYER_ACCELERATION;
  if (distance <= step) return { vx: targetX, vy: targetY };
  const ratio = step / distance;
  return { vx: vx + dx * ratio, vy: vy + dy * ratio };
}

/** Reflect any projectile explicitly marked reflectable, independent of its visual kind/name. */
export function tryReflectEnemyProjectile(state, shot, cellSize = 40) {
  const player = state?.gamePlayer;
  if (!player || !shot || shot.life <= 0) return false;
  const ability = getActorAbility(state.gameActorAbilities, player.form);
  const repel = ability.repel;
  if (!repel || !(player.abilityActiveFrames || player.shieldTimer || 0)) return false;
  const projectileReflectTag = String(repel.projectileReflectTag || 'projectile:reflectable');
  // Legacy boolean remains readable, but all new content uses interaction tags.
  if (!hasInteractionTag(shot, projectileReflectTag) && shot.reflectable !== true) return false;
  const radius = cellSize * (Number(repel.radiusCells) || 3);
  if (shot.x + shot.r < player.x - radius || shot.x - shot.r > player.x + player.w + radius || shot.y + shot.r < player.y - radius || shot.y - shot.r > player.y + player.h) return false;
  state.gameShots.push({
    x: shot.x, y: shot.y, vx: (player.facing || 1) * (Number(repel.reflectedSpeed) || 8), vy: 0,
    r: Math.max(6, Math.min(12, Number(shot.r) || 7)), trail: [],
    life: Number(repel.reflectedLife) || 90, kind: shot.reflectAs || 'reflectedFire',
    interactionTags: ['projectile:player'], distance: 0,
    maxDistance: cellSize * (Number(repel.reflectedMaxDistanceCells) || 10)
  });
  shot.life = 0;
  return true;
}

export function createGameSimulation(dependencies) {
  const { state, CELL, GAME_W, GAME_H, GAME_FALL_ZONE_Y, physics, combat, msg, initGameFromEditor, advanceCampaignStage, playSound = () => {}, showDialogue = () => false, setAudioContext = () => {} } = dependencies;
  const { gameOverlap, gameSolids, hasClearLandingTop, resolvePlayerHorizontal,
    resolvePlayerVertical, findFreePosition, moveEnemyAgainstSolids, syncActorGroundState } = physics;
  const { gameSay, isWispInsidePhaseSurface = combat.isWispInsideStone, isBossType, resolvePlayerEnemyContacts, damageGamePlayer } = combat;

function gameIsWispInsidePhaseSurface(player) {
    return typeof isWispInsidePhaseSurface === 'function' ? isWispInsidePhaseSurface(player) : false;
}

function updateGame() {
    if (!isGameplayActive(state) || !state.gamePlayer) return;
    if (state.gameDialogue?.active) return;
    if (state.gameWon) {
        if (state.gameNextStageTimer > 0 && --state.gameNextStageTimer === 0) advanceCampaignStage?.();
        return;
    }
    if (state.gameRoomEntryTimer > 0)
        state.gameRoomEntryTimer--;
    const p = state.gamePlayer;
    const ability = getActorAbility(state.gameActorAbilities, p.form);
    const wasGrounded = !!p.onGround;
    if (p.invuln > 0)
        p.invuln--;
    if (p.healFlash > 0)
        p.healFlash--;
    if (p.jumpBuffer > 0)
        p.jumpBuffer--;
    const left = state.keys.ArrowLeft, right = state.keys.ArrowRight, up = state.keys.ArrowUp, down = state.keys.ArrowDown, previousX = state.gamePlayer.x, previousY = state.gamePlayer.y;
    const speed = Number(ability.moveSpeed) || 7;
    const phaseTag = ability.phaseTag || null;
    const wispInsidePhaseSurface = !!(phaseTag && ability.phaseFlightInside && gameIsWispInsidePhaseSurface(p));
    const allSolids = gameSolids();
    const isWispPassSurface = surface => !!phaseTag && (hasInteractionTag(surface, phaseTag) || surface.wispPass === true || surface.collision === 'wisp');
    const collisionSolids = allSolids.filter(surface => !(ability.movementMode === 'phase' && isWispPassSurface(surface)));
    // A phase-capable actor passes through tagged surfaces from the sides, while their tops remain valid support surfaces.
    const supportSolids = ability.movementMode === 'phase' ? allSolids : collisionSolids;
    if (p.onGround && !supportSolids.some(s => Math.abs((p.y + p.h) - s.y) <= 2 && p.x < s.x + s.w && p.x + p.w > s.x))
        p.onGround = false;
    let horizontalIntent = 0;
    if (ability.movementMode === 'flight') {
        let dx = (right ? 1 : 0) - (left ? 1 : 0), dy = (down ? 1 : 0) - (up ? 1 : 0), len = Math.hypot(dx, dy) || 1;
        dx /= len;
        dy /= len;
        const targetVx = dx * speed, targetVy = dy * speed;
        const flightVelocity = approachPlayerVector(p.vx || 0, p.vy || 0, targetVx, targetVy);
        p.vx = flightVelocity.vx;
        p.vy = flightVelocity.vy;
        if (dx)
            p.facing = Math.sign(dx);
        if (state.keys.Space) {
            if (!p.facingLocked) {
                p.lockedFacing = p.facing;
                p.facingLocked = true;
            }
            p.facing = p.lockedFacing;
        }
        else {
            p.facingLocked = false;
            if (dx)
                p.facing = Math.sign(dx);
        }
        const solids = gameSolids();
        const attemptedVx = p.vx, attemptedVy = p.vy;
        const nextX = p.x + attemptedVx;
        p.x = Math.max(0, Math.min(state.gameWorldW - p.w, nextX));
        if (p.x !== nextX) p.vx = 0;
        for (const s of solids)
            if (!s.oneWay && gameOverlap(p, s)) {
                if (attemptedVx > 0) p.x = s.x - p.w;
                else if (attemptedVx < 0) p.x = s.x + s.w;
                p.vx = 0;
            }
        p.x = Math.max(0, Math.min(state.gameWorldW - p.w, p.x));
        const previousBottom = p.y + p.h;
        const nextY = p.y + attemptedVy;
        p.y = Math.max(0, Math.min(GAME_H - p.h, nextY));
        if (p.y !== nextY) p.vy = 0;
        for (const s of solids)
            if (gameOverlap(p, s) && (!s.oneWay || (attemptedVy > 0 && previousBottom <= s.y))) {
                if (attemptedVy > 0) p.y = s.y - p.h;
                else if (attemptedVy < 0 && !s.oneWay) p.y = s.y + s.h;
                else continue;
                p.vy = 0;
            }
        p.y = Math.max(0, Math.min(GAME_H - p.h, p.y));
        p.onGround = false;
        if (ability.flightAutoFire) {
            state.gameFireTimer--;
            if (state.gameFireTimer <= 0) {
                const auto = ability.flightAutoFire;
                const ox = p.x + p.w / 2, oy = p.y + p.h / 2;
                for (const angle of (auto.spreadRadians || [0])) {
                    state.gameShots.push({
                        x: ox, y: oy,
                        vx: p.facing * Math.cos(angle) * (Number(auto.speed) || 8),
                        vy: Math.sin(angle) * (Number(auto.speed) || 8),
                        r: Number(auto.radius) || 8, trail: [], life: Number(auto.life) || 150,
                        interactionTags: ['projectile:player']
                    });
                }
                state.gameFireTimer = Math.max(1, Number(auto.intervalFrames) || 30);
            }
        }
    }
    else if (wispInsidePhaseSurface) {
        let dx = (right ? 1 : 0) - (left ? 1 : 0), dy = (down ? 1 : 0) - (up ? 1 : 0), len = Math.hypot(dx, dy) || 1;
        dx /= len;
        dy /= len;
        const targetVx = dx * speed, targetVy = dy * speed;
        const flightVelocity = approachPlayerVector(p.vx || 0, p.vy || 0, targetVx, targetVy);
        p.vx = flightVelocity.vx;
        p.vy = flightVelocity.vy;
        if (dx)
            p.facing = Math.sign(dx);
        const freeSolids = gameSolids().filter(s => !isWispPassSurface(s));
        const attemptedVx = p.vx, attemptedVy = p.vy;
        const nextX = p.x + attemptedVx;
        p.x = Math.max(0, Math.min(state.gameWorldW - p.w, nextX));
        if (p.x !== nextX) p.vx = 0;
        for (const s of freeSolids)
            if (!s.oneWay && gameOverlap(p, s)) {
                if (attemptedVx > 0) p.x = s.x - p.w;
                else if (attemptedVx < 0) p.x = s.x + s.w;
                p.vx = 0;
            }
        p.x = Math.max(0, Math.min(state.gameWorldW - p.w, p.x));
        const nextY = p.y + attemptedVy;
        p.y = Math.max(0, Math.min(GAME_H - p.h, nextY));
        if (p.y !== nextY) p.vy = 0;
        for (const s of freeSolids)
            if (!s.oneWay && gameOverlap(p, s)) {
                if (attemptedVy > 0) p.y = s.y - p.h;
                else if (attemptedVy < 0) p.y = s.y + s.h;
                p.vy = 0;
            }
        p.y = Math.max(0, Math.min(GAME_H - p.h, p.y));
        p.onGround = false;
    }
    else {
        const horizontalInput = (right ? 1 : 0) - (left ? 1 : 0);
        p.vx = approachPlayerVelocity(p.vx || 0, horizontalInput * speed);
        if (horizontalInput)
            p.facing = horizontalInput;
        // Space held: keep the jump buffer armed so landing triggers another jump.
        if (ability.spaceAction === 'jump' && state.keys.Space)
            p.jumpBuffer = 8;
        if (ability.spaceAction === 'jump' && p.jumpBuffer > 0 && p.onGround) {
            p.vy = Number(ability.jumpVelocity) || -11.5;
            p.onGround = false;
            playSound('jump');
            p.jumpBuffer = 0;
            for (const rabbit of state.gameEnemies)
                if (rabbit.alive && rabbit.type === 'rabbit' && rabbit !== state.gamePossessed && rabbit.onGround) {
                    rabbit.vy = -10.5;
                    rabbit.onGround = false;
                }
        }
        if (ability.spaceAction !== 'jump')
            p.jumpBuffer = 0;
        p.vy += 0.62;
        p.vy = Math.min(p.vy, 12);
        horizontalIntent = p.vx;
        p.x = Math.max(0, Math.min(state.gameWorldW - p.w, p.x + p.vx));
        resolvePlayerHorizontal(p, previousX, horizontalIntent, collisionSolids);
    }
    if (ability.movementMode !== 'flight' && !wispInsidePhaseSurface) {
        p.onGround = false;
        p.y += p.vy;
        resolvePlayerVertical(p, previousY, horizontalIntent, collisionSolids);
    }
    if (p.abilityActiveFrames > 0) p.abilityActiveFrames--;
    if (p.abilityCooldown > 0) p.abilityCooldown--;
    // Legacy fields remain synchronized for older renderer/UI builds.
    if (p.shieldTimer > 0) p.shieldTimer = Math.max(0, p.abilityActiveFrames ?? (p.shieldTimer - 1));
    if (p.shieldCooldown > 0) p.shieldCooldown = Math.max(0, p.abilityCooldown ?? (p.shieldCooldown - 1));
    // Wisp can phase through marked surfaces from other directions, but a downward landing
    // stays on their top unless the player deliberately presses Down.
    if (ability.movementMode === 'phase' && phaseTag && !wispInsidePhaseSurface && !down && p.vy >= 0) {
        // All surfaces carrying the actor's phase tag share the same one-way landing rule.
        const phaseSurfaces = allSolids.filter(surface => hasInteractionTag(surface, phaseTag) || surface.wispPass === true || surface.collision === 'wisp');
        for (const surface of phaseSurfaces)
            if (gameOverlap(p, surface) && previousY + p.h <= surface.y && hasClearLandingTop(p, surface, allSolids)) {
                p.y = surface.y - p.h;
                p.vy = 0;
                p.onGround = true;
            }
    }
    if (!wasGrounded && p.onGround) playSound('land');
    resolvePlayerEnemyContacts(previousX, previousY);
    for (const tile of (state.gameTiles || [])) {
        if ((tile.depth || 'ground') === 'ground' && tile.hazard && gameOverlap(p, tile)) { combat.damageGamePlayer?.(); break; }
    }
    for (const item of state.gamePickups)
        if (item.alive && gameOverlap(p, item)) {
            item.alive = false;
            if (p.hp < p.maxHp) {
                p.hp = Math.min(p.maxHp, p.hp + 1);
                playSound('pickup');
                gameSay('星を取った！ HPが1回復');
            }
            else {
                playSound('pickup');
                gameSay('星を取った！ HPは満タン');
            }
        }
    const sourceIndex = state.gameBossDoors.findIndex(d => d.active && gameOverlap(p, d));
    if (sourceIndex >= 0) {
        const targetIndex = state.gameBossDoors.findIndex((d, i) => i !== sourceIndex && d.active);
        if (targetIndex >= 0) {
            const source = state.gameBossDoors[sourceIndex], target = state.gameBossDoors[targetIndex];
            source.active = false;
            target.active = false;
            // Portal direction is determined by the paired door positions. Room
            // geometry is authored by the level designer; it must not create any
            // invisible movement clamp based on inferred wall columns.
            const enteringBossRoom = target.x > source.x;
            state.gameInBossRoom = enteringBossRoom;
            setAudioContext(enteringBossRoom ? 'bossRoom' : 'normal');
            state.gameRoomEntryTimer = enteringBossRoom ? BOSS_ROOM_ENTRY_GRACE_FRAMES : 0;
            if (enteringBossRoom) {
                // A projectile fired while the player was approaching the portal
                // must not follow them into the room and cause an instant hit.
                state.gameEnemyShots = [];
                // Start each boss's attack cycle afresh after the entry grace
                // period instead of inheriting a nearly-complete cooldown.
                for (const boss of state.gameEnemies) {
                    if (boss.type === 'armorBoss') boss.armorAttackTimer = 0;
                    else if (boss.type === 'dragonBoss') {
                        boss.fireTimer = 0;
                        boss.iceTimer = 0;
                        boss.chargeTimer = 0;
                    }
                    else if (boss.type === 'boss') boss.fireTimer = 0;
                }
            }
            // Spawn a full tile beyond the destination portal, centered vertically.
            // Keeping the spawn away from the portal frame and the room boundary avoids
            // the player appearing embedded in the boundary decoration/wall.
            const travelDirection = Math.sign(target.x - source.x) || 1;
            const preferredSpawnX = travelDirection > 0 ? target.x + target.w + CELL : target.x - p.w - CELL;
            const alternateSpawnX = travelDirection > 0 ? target.x - p.w - CELL : target.x + target.w + CELL;
            const spawnFits = x => x >= 0 && x + p.w <= state.gameWorldW;
            const portalSpawn = {
                // At the far stage edge, spawn on the room-facing side of the portal
                // rather than being clamped into the portal frame or inventing room bounds.
                x: spawnFits(preferredSpawnX) ? preferredSpawnX : (spawnFits(alternateSpawnX) ? alternateSpawnX : preferredSpawnX),
                y: Math.max(0, Math.min(GAME_H - p.h, target.y + (target.h - p.h) / 2)),
                w: p.w,
                h: p.h
            };
            const portalSafe = findFreePosition(portalSpawn, gameSolids(), CELL * 8);
            p.x = portalSafe.x;
            p.y = portalSafe.y;
            p.vx = 0;
            p.vy = 0;
            p.onGround = false;
            p.jumpBuffer = 0;
            state.gameShots = [];
            gameSay('入口同士が接続！使用したポータルペアは消滅');
        }
    }
    // No boss-room X clamp here. The designer's actual platforms/blocks/tiles
    // are the only room boundaries; inferred bossBounds used to leave invisible
    // walls after the room geometry was edited or converted to tilemaps.
    // Free-flight forms (including phase-flight while inside a tagged surface)
    // are allowed to descend below the ordinary fall threshold. The world bounds
    // still constrain them, and explicitly hazardous tiles still deal damage.
    const ignoresFallZone = ability.fallZoneImmune === true || wispInsidePhaseSurface;
    if (!ignoresFallZone && p.y >= GAME_FALL_ZONE_Y) {
        initGameFromEditor();
        gameSay('ゲームオーバー！ステージを開始時の状態に戻して再開');
        return;
    }
    for (const shot of state.gameShots) {
        shot.trail.unshift({ x: shot.x, y: shot.y });
        if (shot.trail.length > 12)
            shot.trail.pop();
        const oldX = shot.x, oldY = shot.y;
        shot.x += shot.vx;
        shot.y += shot.vy;
        shot.life--;
        if (shot.kind === 'reflectedIceBlock' || shot.kind === 'reflectedTerrain') {
            shot.distance = (shot.distance || 0) + Math.hypot(shot.x - oldX, shot.y - oldY);
            const hitSolid = gameSolids().some(sol => gameOverlap({ x: shot.x - shot.r, y: shot.y - shot.r, w: shot.r * 2, h: shot.r * 2 }, sol));
            if (hitSolid || shot.distance >= (shot.maxDistance || CELL * 10))
                shot.life = 0;
        }
        for (const e of state.gameEnemies)
            if (shot.life > 0 && e.alive && !e.dying && e !== state.gamePossessed && gameOverlap({ x: shot.x - shot.r, y: shot.y - shot.r, w: shot.r * 2, h: shot.r * 2 }, { x: e.x, y: e.y, w: e.w, h: e.h })) {
                if (shot.kind === 'reflectedDestroyer') {
                    if (e.type === 'dragonBoss') {
                        e.hp -= 100;
                        if (e.hp <= 0) {
                            e.hp = 0;
                            e.dying = true;
                            e.deathTimer = 0;
                            gameSay('ティアマット撃破！');
                        }
                        else
                            gameSay('破壊光弾がティアマットに命中！');
                        shot.life = 0;
                        break;
                    }
                    continue;
                }
                else if (e.type === 'armorBoss') {
                    gameSay('アーマーに火の玉は効かない！');
                }
                else if (isBossType(e.type)) {
                    if (!e.dying) {
                        e.hp--;
                        if (e.hp <= 0) {
                            e.hp = 0;
                            e.dying = true;
                            e.deathTimer = 0;
                            gameSay((e.type === 'dragonBoss' ? 'ティアマット' : '機械要塞') + '撃破！');
                        }
                        else
                            gameSay((e.type === 'dragonBoss' ? 'ティアマット' : '機械要塞') + 'に命中！ 残り HP ' + e.hp + ' / ' + e.maxHp);
                    }
                }
                else if (e.type === 'bigDrone') {
                    e.hp--;
                    if (e.hp <= 0)
                        e.alive = false;
                    else
                        gameSay('大型ドローンに命中！ 残り ' + e.hp + ' / 3');
                }
                else
                    e.alive = false;
                shot.life = 0;
                break;
            }
    }
    state.gameShots = state.gameShots.filter(s => s.life > 0 && s.x >= -20 && s.x <= state.gameWorldW + 20 && s.y >= -20 && s.y <= GAME_H + 20);
    // Unpossessed enemies patrol their own authored range.
    for (const e of state.gameEnemies)
        if (e.alive) {
            if (isBossType(e.type) && e.dying) {
                e.deathTimer++;
                if (e.deathTimer % 18 === 1 || e.deathTimer === 109) {
                    const cx = e.x + e.w * (.2 + Math.random() * .6), cy = e.y + e.h * (.18 + Math.random() * .64), burst = e.deathTimer > 90 ? 18 : 8;
                    state.gameBlastEffects.push({ kind: 'ring', x: cx, y: cy, r: 8, life: 22, maxLife: 22, color: '#ffe28a' });
                    for (let i = 0; i < burst; i++) {
                        const a = Math.random() * Math.PI * 2, v = 1.5 + Math.random() * 4, life = 20 + Math.random() * 22;
                        state.gameBlastEffects.push({ kind: 'spark', x: cx, y: cy, vx: Math.cos(a) * v, vy: Math.sin(a) * v, life, maxLife: life, r: 3 + Math.random() * 6, color: ['#ff6a4d', '#ffb84d', '#ffe98a', '#ef5360'][i % 4] });
                    }
                }
                if (e.deathTimer >= 156)
                    e.alive = false;
                continue;
            }
            if (e.type === 'armorBoss' && e.armorInvuln > 0)
                e.armorInvuln--;
            if (e === state.gamePossessed)
                continue;
            if (e.stunTimer > 0) {
                e.stunTimer--;
                // Repel/stun can move a previously grounded actor off a ledge.
                // Do not let its old grounded flag keep the Idle/Walk animation.
                syncActorGroundState(e, gameSolids());
                continue;
            }
            if (getObjectSpec(e.type)?.possessable === true && !e.released)
                continue;
            const solids = gameSolids();
            let dx = 0, dy = 0;
            if (e.released) {
                e.vy = Math.min((Number(e.vy) || 0) + .62, 12);
                const attemptedDy = e.vy;
                const landed = moveEnemyAgainstSolids(e, 0, attemptedDy, solids);
                if (landed.blockedY && attemptedDy > 0) e.vy = 0;
                if (e.y >= GAME_H - e.h) { e.y = GAME_H - e.h; e.vy = 0; }
                e.vx = Number(e.vx) || 0;
                // Released actors used to stop with vy=0 but never set onGround,
                // so their Fall animation remained selected forever after landing.
                syncActorGroundState(e, solids, attemptedDy, landed.blockedY);
                continue;
            }
            const bossAttackReady = !(state.gameInBossRoom && state.gameRoomEntryTimer > 0);
            if (e.type === 'armorBoss') {
                e.facing = state.gamePlayer.x + state.gamePlayer.w / 2 < e.x + e.w / 2 ? -1 : 1;
                if (bossAttackReady) {
                    e.armorAttackTimer++;
                    if (e.armorAttackTimer >= 90) {
                        e.armorAttackTimer = 0;
                        const dir = e.facing, originX = dir < 0 ? e.x + 5 : e.x + e.w - 5, originY = e.y + 78;
                        if (e.armorAttackPattern === 0) {
                            const tx = state.gamePlayer.x + state.gamePlayer.w / 2, ty = state.gamePlayer.y + state.gamePlayer.h / 2, angle = Math.atan2(ty - originY, tx - originX), speed = 6.5;
                            state.gameEnemyShots.push({ x: originX, y: originY, vx: Math.cos(angle) * speed, vy: Math.sin(angle) * speed, r: 7, life: 180, trail: [], kind: 'armorMissile', armorBoss: true });
                            e.armorAttackPattern = 1;
                        }
                        else {
                            state.gameEnemyShots.push({ x: originX, y: originY, vx: dir * 4.2, vy: 0, r: 16, life: 220, trail: [], kind: 'armorShell', armorBoss: true });
                            e.armorAttackPattern = 0;
                        }
                    }
                }
            }
            else if (e.type === 'dragonBoss') {
                e.phase = (e.phase || 0) + .025;
                e.facing = state.gamePlayer.x + state.gamePlayer.w / 2 < e.x + e.w / 2 ? -1 : 1;
                if ((e.stunTimer || 0) > 0) {
                    dx = e.repelVx || 0;
                    e.stunTimer--;
                    e.repelVx *= .78;
                    e.vy = Math.min((e.vy || 0) + .72, 12);
                    dy = e.vy;
                }
                else {
                    if (e.hp <= 6 && !e.phaseTwo) {
                        e.phaseTwo = true;
                        e.phaseTransition = 90;
                        e.iceStage = 'icicles';
                        e.iceCount = 0;
                        e.iceTimer = 0;
                        e.chargeTimer = 0;
                        e.fireTimer = 0;
                        e.phaseMessageShown = true;
                        state.gameEnemyShots = state.gameEnemyShots.filter(s => s.kind !== 'dragonFire');
                        state.gameBlastEffects.push({ kind: 'ring', x: e.x + e.w / 2, y: e.y + e.h / 2, r: 18, life: 42, maxLife: 42, color: '#8cecff' });
                        for (let i = 0; i < 22; i++) {
                            const a = Math.PI * 2 * i / 22, v = 2 + Math.random() * 3, life = 30 + Math.random() * 18;
                            state.gameBlastEffects.push({ kind: 'spark', x: e.x + e.w / 2, y: e.y + e.h / 2, vx: Math.cos(a) * v, vy: Math.sin(a) * v, life, maxLife: life, r: 3 + Math.random() * 5, color: ['#8cecff', '#d9fbff', '#65cde8'][i % 3] });
                        }
                        gameSay('ティアマットが氷竜に変化した！');
                    }
                    if (e.phaseTransition > 0) {
                        e.phaseTransition--;
                        e.vy = Math.min((e.vy || 0) + .72, 12);
                        dy = e.vy;
                        dx = 0;
                    }
                    else if (!e.phaseTwo) {
                        const tx = e.homeX + Math.sin(e.phase * .5) * 12;
                        dx = tx - e.x;
                        e.vy = Math.min((e.vy || 0) + .72, 12);
                        dy = e.vy;
                        if (bossAttackReady) e.fireTimer = (e.fireTimer || 0) + 1;
                        if (bossAttackReady && e.fireTimer >= 66) {
                            e.fireTimer = 0;
                            const sx = e.facing < 0 ? e.x + 12 : e.x + e.w - 12, sy = e.y + 82;
                            if ((e.firePattern || 0) === 0) {
                                for (const off of [-.24, 0, .24]) {
                                    const a = e.facing < 0 ? Math.PI + off : off;
                                    state.gameEnemyShots.push({ x: sx, y: sy, vx: Math.cos(a) * 5.2, vy: Math.sin(a) * 5.2, r: 10, life: 160, trail: [], kind: 'dragonFire', interactionTags: ['projectile:fire', 'projectile:reflectable'], reflectable: true, reflectAs: 'reflectedFire' });
                                }
                            }
                            else {
                                const tx = state.gamePlayer.x + state.gamePlayer.w / 2, ty = state.gamePlayer.y + state.gamePlayer.h / 2, angle = Math.atan2(ty - sy, tx - sx);
                                state.gameEnemyShots.push({ x: sx, y: sy, vx: Math.cos(angle) * 6, vy: Math.sin(angle) * 6, r: 10, life: 180, trail: [], kind: 'dragonFire', interactionTags: ['projectile:fire', 'projectile:reflectable'], reflectable: true, reflectAs: 'reflectedFire' });
                            }
                            e.firePattern = 1 - (e.firePattern || 0);
                        }
                    }
                    else {
                        if (e.iceStage === 'icicles') {
                            dx = (e.homeX - e.x) * .08;
                            e.vy = Math.min((e.vy || 0) + .72, 12);
                            dy = e.vy;
                            if (bossAttackReady) e.iceTimer = (e.iceTimer || 0) + 1;
                            if (bossAttackReady && e.iceCount < 10 && e.iceTimer >= 18) {
                                e.iceTimer = 0;
                                e.iceCount++;
                                const targetX = Math.max(12, Math.min(state.gameWorldW - 12, state.gamePlayer.x + state.gamePlayer.w / 2));
                                state.gameEnemyShots.push({ x: targetX, y: Math.max(0, state.gamePlayer.y - 7 * CELL), vx: 0, vy: 2.8, r: 9, life: 220, trail: [], kind: 'dragonIcicle', gravity: .16, interactionTags: ['projectile:ice', 'projectile:reflectable'], reflectable: true, reflectAs: 'reflectedIcicle' });
                            }
                            if (bossAttackReady && e.iceCount >= 10 && e.iceTimer >= 24) {
                                e.iceStage = 'destroyCharge';
                                e.chargeTimer = 0;
                            }
                        }
                        else if (e.iceStage === 'destroyCharge') {
                            dx = (e.homeX - e.x) * .08;
                            e.vy = Math.min((e.vy || 0) + .72, 12);
                            dy = e.vy;
                            if (bossAttackReady) e.chargeTimer++;
                            if (bossAttackReady && e.chargeTimer >= 300) {
                                const sx = e.x + e.w / 2, sy = e.y + e.h * .48, tx = state.gamePlayer.x + state.gamePlayer.w / 2, ty = state.gamePlayer.y + state.gamePlayer.h / 2, angle = Math.atan2(ty - sy, tx - sx), speed = 4.2;
                                state.gameEnemyShots.push({ x: sx, y: sy, vx: Math.cos(angle) * speed, vy: Math.sin(angle) * speed, r: 14, life: 360, trail: [], kind: 'dragonDestroyer', interactionTags: ['projectile:arcane', 'projectile:reflectable'], reflectable: true, reflectAs: 'reflectedDestroyer' });
                                e.iceStage = 'destroyRecover';
                                e.chargeTimer = 0;
                            }
                        }
                        else if (e.iceStage === 'destroyRecover') {
                            dx = (e.homeX - e.x) * .12;
                            e.vy = Math.min((e.vy || 0) + .72, 12);
                            dy = e.vy;
                            if (bossAttackReady) e.chargeTimer++;
                            if (bossAttackReady && e.chargeTimer >= 42) {
                                e.iceStage = 'icicles';
                                e.iceCount = 0;
                                e.iceTimer = 0;
                                e.chargeTimer = 0;
                            }
                        }
                    }
                }
            }
            else if (e.type === 'boss') {
                e.phase = (e.phase || 0) + .025;
                const tx = e.homeX + Math.sin(e.phase * .65) * 7, ty = e.homeY + Math.sin(e.phase) * 10;
                dx = tx - e.x;
                dy = ty - e.y;
                if (bossAttackReady) e.fireTimer = (e.fireTimer || 0) + 1;
                if (bossAttackReady && e.fireTimer >= 30) {
                    e.fireTimer = 0;
                    const cx = e.x + e.w / 2, cy = e.y + e.h / 2;
                    for (let i = 0; i < 5; i++) {
                        const angle = Math.random() * Math.PI * 2, speed = 4.2;
                        state.gameEnemyShots.push({ x: cx, y: cy, vx: Math.cos(angle) * speed, vy: Math.sin(angle) * speed, r: 9, life: 190, trail: [] });
                    }
                }
            }
            else if (e.type === 'redDrone') {
                e.phase = (e.phase || 0) + .035;
                const tx = Math.max(0, Math.min(state.gameWorldW - e.w, e.homeX + Math.cos(e.phase) * 72)), ty = Math.max(0, Math.min(GAME_H - e.h, e.homeY + Math.sin(e.phase * 1.35) * 48));
                dx = tx - e.x;
                dy = ty - e.y;
            }
            else if (e.type === 'bird') {
                e.phase = (e.phase || 0) + .045;
                const tx = e.x + e.dir * .5, ty = e.homeY + Math.sin(e.phase) * 12;
                if (tx < e.range[0] || tx > e.range[1])
                    e.dir *= -1;
                else
                    dx = e.dir * .5;
                dy = ty - e.y;
            }
            else if (e.type === 'rabbit') {
                e.vy = Math.min((e.vy || 0) + .62, 12);
                dy = e.vy;
            }
            else if (e.type === 'archer') {
                const px = state.gamePlayer.x + state.gamePlayer.w / 2, py = state.gamePlayer.y + state.gamePlayer.h / 2, ex = e.x + e.w / 2, ey = e.y + e.h * .45, dist = Math.hypot(px - ex, py - ey);
                if (dist < 430)
                    e.facing = px < ex ? -1 : 1;
                e.attackTimer = (e.attackTimer || 0) + 1;
                if (dist < 430 && e.attackTimer >= 105) {
                    e.attackTimer = 0;
                    state.gameEnemyShots.push({ x: ex + e.facing * 18, y: ey + 5, vx: e.facing * 6.2, vy: 0, r: 7, life: 150, trail: [], kind: 'thrownStone', interactionTags: ['projectile:stone', 'projectile:reflectable'], reflectable: true, reflectAs: 'reflectedStone' });
                }
            }
            else if (e.type === 'witch') {
                const px = state.gamePlayer.x + state.gamePlayer.w / 2, py = state.gamePlayer.y + state.gamePlayer.h / 2, ex = e.x + e.w / 2, ey = e.y + e.h * .45, dist = Math.hypot(px - ex, py - ey);
                if (dist < 430)
                    e.facing = px < ex ? -1 : 1;
                e.attackTimer = (e.attackTimer || 0) + 1;
                e.vy = Math.min((e.vy || 0) + .55, 10);
                dy = e.vy;
                if ((e.attackWindup || 0) > 0) {
                    e.attackWindup--;
                    if (e.attackWindup === 0) {
                        state.gameEnemyShots.push({ x: ex + e.facing * 18, y: ey + 5, vx: e.facing * 5.4, vy: 0, r: 9, life: 150, trail: [], kind: 'witchFire', interactionTags: ['projectile:fire', 'projectile:reflectable'], reflectable: true, reflectAs: 'reflectedFire' });
                        e.attackRecovery = 10;
                        e.attackTimer = 0;
                    }
                }
                else if ((e.attackRecovery || 0) > 0) {
                    e.attackRecovery--;
                }
                else if (dist < 430 && e.attackTimer >= 82) {
                    e.attackWindup = 18;
                }
                else {
                    dx = e.dir * .7;
                }
            }
            else if (e.type === 'bat') {
                dx = e.dir * 1.7;
            }
            else if (e.type === 'wisp') {
                e.vy = Math.min((e.vy || 0) + .55, 10);
                const nextX = e.x + e.dir * .75;
                if (nextX < e.range[0] || nextX > e.range[1])
                    e.dir *= -1;
                dx = e.dir * .75;
                dy = e.vy;
            }
            else if (e.type === 'enemySlime' || e.type === 'beetle') {
                e.vy = Math.min((e.vy || 0) + .55, 10);
                dx = e.dir * 1.4;
                dy = e.vy;
            }
            else if (e.type !== 'drone' && e.type !== 'bigDrone')
                dx = e.dir * .75;
            // Direction-driven sprites face the direction in which they are
            // actually travelling. A wall bounce updates both movement and art
            // orientation in the same tick, so no renderer keeps a stale SVG-era
            // default facing value.
            if (e.faceMovement === true && Math.abs(dx) > 0.0001)
                e.facing = Math.sign(dx);
            const attemptedDy = dy;
            let hit = { blockedX: false, blockedY: false };
            if (dx || dy) {
                hit = moveEnemyAgainstSolids(e, dx, dy, solids);
                e.vx = dx;
                if ((e.type === 'beetle' || e.type === 'wisp' || e.type === 'enemySlime' || e.type === 'bat' || e.type === 'witch') && hit.blockedX) {
                    e.dir *= -1;
                    if (e.faceMovement === true)
                        e.facing = Math.sign(e.dir) || e.facing || 1;
                }
            }
            else {
                e.vx = 0;
            }
            // All grounded-capable actors share one landing rule. Previously
            // only rabbits retained onGround, leaving slimes/witches/companions
            // in the Fall state even after their vertical velocity was stopped.
            if (hit.blockedY && attemptedDy > 0 && Number.isFinite(Number(e.vy))) e.vy = 0;
            syncActorGroundState(e, solids, attemptedDy, hit.blockedY);
            const enemyAbility = getActorAbility(state.gameActorAbilities, e.type);
            if (e.y >= GAME_FALL_ZONE_Y && enemyAbility.fallZoneImmune !== true)
                e.alive = false;
        }
    for (const shot of state.gameEnemyShots) {
        const oldShotY = shot.y;
        shot.trail.unshift({ x: shot.x, y: shot.y });
        if (shot.trail.length > 10)
            shot.trail.pop();
        if (shot.kind === 'dragonDestroyer') {
            const tx = state.gamePlayer.x + state.gamePlayer.w / 2, ty = state.gamePlayer.y + state.gamePlayer.h / 2, desired = Math.atan2(ty - shot.y, tx - shot.x), speed = 4.2, current = Math.atan2(shot.vy, shot.vx), delta = Math.atan2(Math.sin(desired - current), Math.cos(desired - current)), angle = current + Math.max(-.055, Math.min(.055, delta));
            shot.vx = Math.cos(angle) * speed;
            shot.vy = Math.sin(angle) * speed;
        }
        shot.x += shot.vx;
        shot.y += shot.vy;
        if (shot.gravity)
            shot.vy += shot.gravity;
        shot.life--;
        if (shot.kind === 'dragonIcicle' && shot.life > 0 && shot.vy >= 0 && gameSolids().some(sol => shot.x >= sol.x - shot.r && shot.x <= sol.x + sol.w + shot.r && oldShotY + shot.r <= sol.y && shot.y + shot.r >= sol.y)) {
            shot.life = 0;
            continue;
        }
        const shotRect = { x: shot.x - shot.r, y: shot.y - shot.r, w: shot.r * 2, h: shot.r * 2 };
        const projectileTags = Array.isArray(shot.interactionTags) ? shot.interactionTags : [];
        const blockedByTaggedSurface = [...(state.gameBlocks || []).filter(block => !block.broken), ...(state.gameTiles || []).filter(tile => (tile.depth || 'ground') === 'ground')]
            .some(surface => projectileTags.some(tag => hasInteractionTag(surface, `blocks:${String(tag).replace(/^projectile:/, '')}`)) && gameOverlap(shotRect, surface));
        if (shot.life > 0 && blockedByTaggedSurface) {
            shot.life = 0;
            continue;
        }
        if (shot.life > 0 && tryReflectEnemyProjectile(state, shot, CELL)) continue;
        if (shot.life > 0 && gameOverlap(shotRect, state.gamePlayer)) {
            // `ability` is resolved once at the beginning of this frame from the player's current form.
            // Do not reference a separate playerAbility variable here: it is not in this scope.
            const phaseImmune = (ability.projectileImmunityTags || []).some(tag => projectileTags.includes(tag));
            if (!phaseImmune) {
                // A boss's invulnerability protects the boss body only. Projectiles
                // already fired remain independent attacks; only the player's own
                // invulnerability (inside damageGamePlayer) can suppress their hit.
                damageGamePlayer();
                shot.life = 0;
            }
        }
    }
    state.gameEnemyShots = state.gameEnemyShots.filter(s => s.life > 0 && s.x >= -40 && s.x <= state.gameWorldW + 40 && s.y >= -40 && s.y <= GAME_H + 40);
    if (state.gamePlayer.hp <= 0) {
        initGameFromEditor();
        gameSay('ゲームオーバー！HPがなくなりました。ステージをリセットして再開');
        return;
    }
    for (const fx of state.gameBlastEffects) {
        fx.x += fx.vx || 0;
        fx.y += fx.vy || 0;
        fx.vx = (fx.vx || 0) * .96;
        fx.vy = (fx.vy || 0) * .96;
        fx.life--;
    }
    state.gameBlastEffects = state.gameBlastEffects.filter(fx => fx.life > 0);
    if (state.gamePossessed) {
        state.gamePossessed.x = p.x + (p.w - state.gamePossessed.w) / 2;
        state.gamePossessed.y = p.y + (p.h - state.gamePossessed.h) / 2;
    }
    state.gameCamera = Math.max(0, Math.min(state.gameWorldW - GAME_W, p.x - GAME_W * .38));
    const hasNextCampaignStage = Number.isInteger(state.campaignIndex)
        && state.campaignIndex >= 0
        && state.campaignStages?.length > state.campaignIndex + 1;
    const bossInStage = state.gameEnemies.some(e => isBossType(e.type));
    if (bossInStage) {
        const bossActive = state.gameEnemies.some(e => isBossType(e.type) && e.alive);
        if (!bossActive && !state.gameBlastEffects.length) {
            state.gameWon = true;
            state.gameMessage = 'ボス撃破！ステージクリア！';
            playSound('goal');
            if (hasNextCampaignStage) state.gameNextStageTimer = 100;
            else { state.gameCampaignComplete = true; setAudioContext('ending'); showDialogue('ending'); }
            if (hasNextCampaignStage) { setAudioContext('clear'); showDialogue('clear'); }
        }
    }
    else if (p.x > state.gameGoal.x - 20) {
        state.gameWon = true;
        state.gameMessage = 'ステージクリア！';
        playSound('goal');
        if (hasNextCampaignStage) state.gameNextStageTimer = 100;
        else { state.gameCampaignComplete = true; setAudioContext('ending'); showDialogue('ending'); }
        if (hasNextCampaignStage) { setAudioContext('clear'); showDialogue('clear'); }
    }
    if (state.gameHintTimer > 0)
        state.gameHintTimer--;
    else
        state.gameMessage = state.gamePossessed ? (wispInsidePhaseSurface ? 'すり抜け地形の中：自由飛行（Eでは解除できない）' : 'Eで旅人に戻る') : '味方の近くで E / 憑依・ナースで回復';
    const who = ({ human: '旅人', beetle: 'スライム', wisp: 'ウィスプ', bird: '赤い鳥', mage: '魔導士' })[p.form] || p.form;
    const objective = ability.description ? `能力：${ability.description}` : '目的：敵に憑依して道を切り開こう';
    msg((state.gameWon ? 'ステージクリア！' : '操作キャラ：' + who + '　｜　' + objective + '　｜　' + state.gameMessage));
}

  return { updateGame };
}
