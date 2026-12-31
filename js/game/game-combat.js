import { getObjectName as typeName, getObjectSpec } from '../core/object-catalog.js';
import { getActorAbility, hasInteractionTag } from '../core/actor-abilities.js';
import { isGameplayActive } from './game-state.js';

/** Possession, contact damage and combat actions. */
export function createGameCombat(dependencies) {
  const { state, CELL, GAME_H, physics, playSound = () => {} } = dependencies;
  const { gameOverlap, gameSolids, findFreePosition, isActorSupported } = physics;

function gameSay(t) { state.gameMessage = t; state.gameHintTimer = 150; }

function getGameplayActorName(type) {
    return ['boss', 'armorBoss', 'dragonBoss'].includes(type) ? 'ボス' : typeName(type);
}

function actorAbility(actor) {
    return getActorAbility(state.gameActorAbilities, actor?.form || 'human');
}

function isActorInsidePhaseSurface(p) {
    if (!p) return false;
    const phaseTag = actorAbility(p).phaseTag;
    if (!phaseTag) return false;
    const surfaces = [
        ...(state.gameBlocks || []).filter(block => !block.broken),
        ...(state.gameTiles || []).filter(tile => (tile.depth || 'ground') === 'ground')
    ];
    return surfaces.some(surface => (hasInteractionTag(surface, phaseTag) || surface.wispPass === true || surface.collision === 'wisp') && gameOverlap(p, surface) && p.y + p.h > surface.y + 6);
}

function isWispInsidePhaseSurface(p) { return isActorInsidePhaseSurface(p); }
// Keep the legacy name available to existing callers while broadening the behavior to marked tile surfaces.
const isWispInsideStone = isWispInsidePhaseSurface;

function possessGame() {
    if (!isGameplayActive(state) || !state.gamePlayer || state.gameWon)
        return;
    if (state.gamePossessed) {
        if (isWispInsideStone(state.gamePlayer)) {
            gameSay('すり抜け地形の中では憑依を解除できない');
            return;
        }
        const released = state.gamePossessed, solids = gameSolids();
        // Commit the controlled position first, then reset the patrol origin so AI cannot snap back.
        released.x = state.gamePlayer.x + (state.gamePlayer.w - released.w) / 2;
        released.y = state.gamePlayer.y + (state.gamePlayer.h - released.h) / 2;
        const enemySafe = findFreePosition(released, solids, Math.max(state.gameWorldW, GAME_H));
        released.x = enemySafe.x;
        released.y = enemySafe.y;
        released.homeX = released.x;
        released.homeY = released.y;
        released.phase = 0;
        released.vx = 0;
        released.vy = Math.max(0, Number(released.vy) || 0);
        released.onGround = isActorSupported(released, solids);
        released.spriteAnimationActor = released.type;
        released.spriteAnimationState = released.onGround ? 'idle' : 'fall';
        released.released = true;
        released.range = [Math.max(0, released.x - 70), Math.min(state.gameWorldW - released.w, released.x + 70)];
        state.gamePossessed = null;
        state.gamePlayer.form = 'human';
        delete state.gamePlayer.spritePaletteId;
        state.gamePlayer.w = 30;
        state.gamePlayer.h = 46;
        state.gamePlayer.invuln = Math.max(state.gamePlayer.invuln || 0, 60);
        const playerSafe = findFreePosition(state.gamePlayer, solids, Math.max(state.gameWorldW, GAME_H));
        state.gamePlayer.x = playerSafe.x;
        state.gamePlayer.y = playerSafe.y;
        state.gamePlayer.vx = state.gamePlayer.vy = 0;
        state.gamePlayer.onGround = isActorSupported(state.gamePlayer, solids);
        state.gamePlayer.spriteAnimationActor = 'player';
        state.gamePlayer.spriteAnimationState = state.gamePlayer.onGround ? 'idle' : 'fall';
        playSound('release');
        gameSay('旅人に戻った！');
        return;
    }
    let nurseTarget = null, nurseDist = 90, sleepingNurseNearby = false;
    for (const n of state.gameNurses) {
        const d = Math.hypot((n.x + n.w / 2) - (state.gamePlayer.x + state.gamePlayer.w / 2), (n.y + n.h / 2) - (state.gamePlayer.y + state.gamePlayer.h / 2));
        if (d < nurseDist) {
            if (!n.used) {
                nurseDist = d;
                nurseTarget = n;
            }
            else
                sleepingNurseNearby = true;
        }
    }
    if (nurseTarget) {
        if (state.gamePlayer.hp < state.gamePlayer.maxHp) {
            state.gamePlayer.hp = state.gamePlayer.maxHp;
            nurseTarget.used = true;
            state.gamePlayer.healFlash = 90;
            gameSay('ナースがHPを全回復！ナースは眠りについた');
        }
        else
            gameSay('HPはすでに満タン！');
        return;
    }
    if (sleepingNurseNearby) {
        gameSay('このナースは回復を使い果たして眠っている');
        return;
    }
    let target = null, dist = 90;
    for (const e of state.gameEnemies)
        if (e.alive && getObjectSpec(e.type)?.possessable === true) {
            const d = Math.hypot((e.x + e.w / 2) - (state.gamePlayer.x + state.gamePlayer.w / 2), (e.y + e.h / 2) - (state.gamePlayer.y + state.gamePlayer.h / 2));
            if (d < dist) {
                dist = d;
                target = e;
            }
        }
    if (target) {
        state.gamePlayer.form = target.type;
        if (target.spritePaletteId) state.gamePlayer.spritePaletteId = target.spritePaletteId;
        else delete state.gamePlayer.spritePaletteId;
        if (target.type === 'bird') {
            state.gamePlayer.w = target.w;
            state.gamePlayer.h = target.h;
        }
        const desired = { x: target.x + (target.w - state.gamePlayer.w) / 2, y: target.y + (target.h - state.gamePlayer.h) / 2, w: state.gamePlayer.w, h: state.gamePlayer.h };
        const safe = findFreePosition(desired, gameSolids(), 160);
        state.gamePlayer.x = safe.x;
        state.gamePlayer.y = safe.y;
        state.gamePlayer.vx = state.gamePlayer.vy = 0;
        state.gamePlayer.onGround = isActorSupported(state.gamePlayer, gameSolids());
        state.gamePlayer.spriteAnimationActor = state.gamePlayer.form;
        const playerAbility = actorAbility(state.gamePlayer);
        const isFreeFlyingForm = playerAbility.movementMode === 'flight' || (playerAbility.movementMode === 'phase' && playerAbility.phaseFlightInside && isActorInsidePhaseSurface(state.gamePlayer));
        state.gamePlayer.spriteAnimationState = state.gamePlayer.onGround || isFreeFlyingForm ? 'idle' : 'fall';
        state.gamePossessed = target;
        target.released = false;
        target.onGround = false;
        target.vy = 0;
        playSound('possess');
        state.gameFireTimer = 0;
        const possessedAbility = getActorAbility(state.gameActorAbilities, target.type);
        gameSay(`${getGameplayActorName(target.type)}に憑依！${possessedAbility.description || '能力を使用できる'}`);
    }
    else
        gameSay('近くに憑依できる敵がいない');
}

function isBossType(type) { return type === 'boss' || type === 'armorBoss' || type === 'dragonBoss'; }

function resolvePlayerEnemyContacts(previousX, previousY) {
    const p = state.gamePlayer;
    if (!p)
        return;
    let damagingContact = false;
    for (const e of state.gameEnemies) {
        if (!e.alive || e === state.gamePossessed || getObjectSpec(e.type)?.possessable === true)
            continue;
        const prevRight = previousX + p.w, prevBottom = previousY + p.h;

        // Some bosses need a stompable top surface without making their full
        // artwork rectangle a tall, invisible side wall. Collision shapes are
        // data-driven by the object profile and remain independent of sprites.
        const contactProfile = e.playerCollision || getObjectSpec(e.type)?.runtime?.playerCollision;
        if (contactProfile?.mode === 'stompable-boss') {
            const rectFromProfile = shape => shape ? ({
                x: e.x + Number(shape.x || 0),
                y: e.y + Number(shape.y || 0),
                w: Math.max(0, Number(shape.w) || 0),
                h: Math.max(0, Number(shape.h) || 0)
            }) : null;
            const top = rectFromProfile(contactProfile.top);
            const side = rectFromProfile(contactProfile.side);
            const hurt = rectFromProfile(contactProfile.hurt) || { x: e.x, y: e.y, w: e.w, h: e.h };
            const currentBottom = p.y + p.h;
            const topHorizontalOverlap = top && p.x < top.x + top.w && p.x + p.w > top.x;
            const crossedStompSurface = topHorizontalOverlap && p.vy >= 0
                && prevBottom <= top.y + 5 && currentBottom >= top.y;
            if (crossedStompSurface) {
                armorStomp(e, p, top.y);
                continue;
            }

            // Only the lower body is a side blocker. The upper armor silhouette
            // can be cleared during a jump, allowing high-jump actors to reach
            // the top surface instead of colliding with a 160px-tall rectangle.
            if (side && gameOverlap(p, side)) {
                const crossedSideFromLeft = previousX + p.w <= side.x + 4 && p.x + p.w > side.x;
                const crossedSideFromRight = previousX >= side.x + side.w - 4 && p.x < side.x + side.w;
                if (crossedSideFromLeft) {
                    p.x = side.x - p.w;
                    if (p.vx > 0) p.vx = 0;
                } else if (crossedSideFromRight) {
                    p.x = side.x + side.w;
                    if (p.vx < 0) p.vx = 0;
                } else {
                    const leftPush = p.x + p.w - side.x;
                    const rightPush = side.x + side.w - p.x;
                    if (leftPush <= rightPush) p.x = side.x - p.w;
                    else p.x = side.x + side.w;
                    p.vx = 0;
                }
            }
            if (gameOverlap(p, hurt) && p.invuln <= 0 && e.armorInvuln <= 0)
                damagingContact = true;
            continue;
        }

        if (!gameOverlap(p, e)) continue;
        const crossedFromLeft = prevRight <= e.x + 4 && p.x + p.w > e.x;
        const crossedFromRight = previousX >= e.x + e.w - 4 && p.x < e.x + e.w;
        const crossedFromAbove = prevBottom <= e.y + 5 && p.y + p.h > e.y;
        const crossedFromBelow = previousY >= e.y + e.h - 5 && p.y < e.y + e.h;
        if (crossedFromAbove && p.vy >= 0 && e.type === 'armorBoss') {
            armorStomp(e, p);
            continue;
        }
        if (p.invuln > 0) {
            if (crossedFromAbove && p.vy >= 0) {
                p.y = e.y - p.h;
                p.onGround = false;
                const stomp = actorAbility(p).stomp || {};
                const requiresAbility = getObjectSpec(e.type)?.stompRequiresAbility;
                const canStomp = !isBossType(e.type) && (!requiresAbility || (requiresAbility === 'stompFlying' && stomp.canStompFlying));
                if (canStomp) {
                    e.alive = false;
                    p.vy = Number(stomp.bounceVelocity) || -9;
                    gameSay(getGameplayActorName(e.type) + 'を踏みつけて撃破！');
                }
                else
                    p.vy = Number(stomp.blockedBounceVelocity) || -8;
            }
            continue;
        }
        if (crossedFromAbove && p.vy >= 0) {
            p.y = e.y - p.h;
            p.onGround = false;
            const stomp = actorAbility(p).stomp || {};
            const requiresAbility = getObjectSpec(e.type)?.stompRequiresAbility;
            const canStomp = !isBossType(e.type) && (!requiresAbility || (requiresAbility === 'stompFlying' && stomp.canStompFlying));
            if (canStomp) {
                e.alive = false;
                p.vy = Number(stomp.bounceVelocity) || -9;
                gameSay(getGameplayActorName(e.type) + 'を踏みつけて撃破！');
            }
            else {
                p.vy = Number(stomp.blockedBounceVelocity) || -8;
                damagingContact = true;
            }
        }
        else if (crossedFromBelow && p.vy < 0) {
            p.y = e.y + e.h;
            p.vy = 0;
            if (e.type === 'armorBoss' && e.armorInvuln <= 0)
                damagingContact = true;
        }
        else if (crossedFromLeft) {
            p.x = e.x - p.w;
            p.vx = 0;
            if (e.type !== 'armorBoss' || e.armorInvuln <= 0)
                damagingContact = true;
        }
        else if (crossedFromRight) {
            p.x = e.x + e.w;
            p.vx = 0;
            if (e.type !== 'armorBoss' || e.armorInvuln <= 0)
                damagingContact = true;
        }
        else {
            const pushLeft = p.x + p.w - e.x, pushRight = e.x + e.w - p.x;
            const pushUp = p.y + p.h - e.y, pushDown = e.y + e.h - p.y;
            const horizontal = Math.min(pushLeft, pushRight), vertical = Math.min(pushUp, pushDown);
            if (vertical < horizontal) {
                if (pushUp <= pushDown) {
                    p.y = e.y - p.h;
                    if (p.vy > 0)
                        p.vy = 0;
                    p.onGround = true;
                    if (e.type !== 'armorBoss' || e.armorInvuln <= 0)
                        damagingContact = true;
                }
                else {
                    p.y = e.y + e.h;
                    if (p.vy < 0)
                        p.vy = 0;
                    if (e.type === 'armorBoss' && e.armorInvuln <= 0)
                        damagingContact = true;
                }
            }
            else if (pushLeft <= pushRight) {
                p.x = e.x - p.w;
                if (p.vx > 0)
                    p.vx = 0;
                if (e.type !== 'armorBoss' || e.armorInvuln <= 0)
                    damagingContact = true;
            }
            else {
                p.x = e.x + e.w;
                if (p.vx < 0)
                    p.vx = 0;
                if (e.type !== 'armorBoss' || e.armorInvuln <= 0)
                    damagingContact = true;
            }
        }
    }
    p.x = Math.max(0, Math.min(state.gameWorldW - p.w, p.x));
    p.y = Math.max(0, Math.min(GAME_H - p.h, p.y));
    if (damagingContact)
        damageGamePlayer();
}

function armorStomp(e, p, stompTop = e.y) { const stomp = actorAbility(p).stomp || {}; p.y = stompTop - p.h; p.onGround = false; p.vy = Number(stomp.bounceVelocity) || -9; if (!(Number(stomp.armoredDamage) > 0)) {
    if (e.armorInvuln <= 0) damageGamePlayer();
    return;
} if (e.armorInvuln > 0) {
    gameSay('ボスは無敵中！');
    return;
} e.hp = Math.max(0, e.hp - Math.max(1, Math.floor(Number(stomp.armoredDamage) || 1))); e.armorInvuln = 180; if (e.hp === 0) {
    e.dying = true;
    e.deathTimer = 0;
    e.armorInvuln = 0;
    gameSay('ボス撃破！');
}
else
    gameSay('ボスに踏みつけ命中！ HP ' + e.hp + ' / 5'); }

function damageGamePlayer() { const p = state.gamePlayer; if (!p || p.invuln > 0 || p.hp <= 0)
    return false; p.hp = Math.max(0, p.hp - 1); p.invuln = 60; playSound('damage'); gameSay('ダメージ！ HP ' + p.hp + ' / ' + p.maxHp); return true; }

function activateActorAbility() {
    const p = state.gamePlayer;
    if (!p) return false;
    const ability = actorAbility(p);
    const repel = ability.repel;
    if (!repel || ability.spaceAction !== 'repel') return false;
    const cooldown = Math.max(0, Number(p.abilityCooldown ?? p.shieldCooldown) || 0);
    if (cooldown > 0) return false;

    p.abilityActiveFrames = Math.max(1, Number(repel.activeFrames) || 9);
    p.abilityCooldown = Math.max(1, Number(repel.cooldownFrames) || 28);
    p.shieldTimer = p.abilityActiveFrames;
    p.shieldCooldown = p.abilityCooldown;
    p.invuln = Math.max(p.invuln || 0, Number(repel.invulnerabilityFrames) || 0);

    const cx = p.x + p.w / 2, cy = p.y + p.h / 2, dir = p.facing || -1;
    const radius = CELL * Math.max(.25, Number(repel.radiusCells) || 3);
    const reflectTag = String(repel.reflectableTag || 'reflectable');
    let count = 0;
    const reflectedSurface = surface => {
        const sx = surface.x + surface.w / 2, sy = surface.y + surface.h / 2;
        if (Math.abs(sx - cx) > radius + p.w / 2 || Math.abs(sy - cy) > radius + p.h / 2) return false;
        const isTileSurface = Number.isInteger(Number(surface.index)) && !!surface.assetId;
        // Snapshot the source appearance before the original surface is removed.
        // Reflected tiles keep the exact atlas crop; legacy block objects keep their original renderer type.
        const visual = isTileSurface
            ? {
                kind: 'tile', assetId: surface.assetId, index: Number(surface.index),
                tileWidth: Math.max(1, Number(surface.tileSourceWidth) || CELL),
                tileHeight: Math.max(1, Number(surface.tileSourceHeight) || CELL),
                width: Math.max(1, Number(surface.w) || CELL),
                height: Math.max(1, Number(surface.h) || CELL)
            }
            : {
                kind: 'legacy-block', objectType: String(surface.type || 'stone'),
                width: Math.max(1, Number(surface.w) || CELL),
                height: Math.max(1, Number(surface.h) || CELL)
            };
        state.gameShots.push({
            x: sx, y: sy, vx: dir * (Number(repel.reflectedSpeed) || 8), vy: 0,
            w: visual.width, h: visual.height,
            r: Math.max(7, Math.min(20, Math.min(surface.w, surface.h) * .38)), trail: [],
            life: Math.max(1, Number(repel.reflectedLife) || 100), kind: 'reflectedTerrain', visual,
            distance: 0, maxDistance: CELL * (Number(repel.reflectedMaxDistanceCells) || 10)
        });
        count++;
        return true;
    };

    for (const block of state.gameBlocks || []) {
        if (block.broken || !hasInteractionTag(block, reflectTag)) continue;
        if (reflectedSurface(block) && repel.removeReflectableSurface !== false) block.broken = true;
    }
    if (repel.removeReflectableSurface !== false) {
        const remaining = [];
        for (const tile of state.gameTiles || []) {
            if ((tile.depth || 'ground') === 'ground' && hasInteractionTag(tile, reflectTag)) {
                if (reflectedSurface(tile)) continue;
            }
            remaining.push(tile);
        }
        state.gameTiles = remaining;
        state.gameBackgroundTiles = remaining.filter(tile => tile.depth === 'background');
        state.gameForegroundTiles = remaining.filter(tile => tile.depth === 'foreground');
    } else {
        for (const tile of state.gameTiles || []) if ((tile.depth || 'ground') === 'ground' && hasInteractionTag(tile, reflectTag)) reflectedSurface(tile);
    }

    if (repel.pushEnemies !== false) for (const e of state.gameEnemies) {
        if (!e.alive || e === state.gamePossessed || isBossType(e.type) && e.dying) continue;
        const ex = e.x + e.w / 2, ey = e.y + e.h / 2, front = (ex - cx) * dir;
        if (front > 0 && front <= CELL * (Number(repel.enemyForwardCells) || 2) && Math.abs(ey - cy) < (Number(repel.enemyVerticalRange) || 58)) {
            const response = getObjectSpec(e.type)?.repelResponse || 'push';
            if (response === 'dragon-stagger') {
                e.repelVx = dir * 7.5;
                e.stunTimer = Math.max(e.stunTimer || 0, 16);
                e.repelFlash = 16;
            } else if (response === 'push' && !isBossType(e.type)) {
                e.x = Math.max(0, Math.min(state.gameWorldW - e.w, e.x + dir * 72));
                e.stunTimer = 24;
            } else {
                e.armorInvuln = Math.max(e.armorInvuln || 0, 18);
            }
            count++;
        }
    }
    gameSay(count ? '能力で攻撃・対象を跳ね返した！' : '能力を発動！');
    return true;
}

// Backward-compatible export name for older callers; behavior is selected by actor data.
const mageRepel = activateActorAbility;


  return {
    gameSay, isWispInsideStone, isWispInsidePhaseSurface, isActorInsidePhaseSurface, possessGame, isBossType,
    resolvePlayerEnemyContacts, armorStomp, damageGamePlayer, activateActorAbility, mageRepel
  };
}
