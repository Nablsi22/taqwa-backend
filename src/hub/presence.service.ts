import { Injectable } from '@nestjs/common';
import { HUB_RULES } from './hub.rules';

/**
 * «في التطبيق الآن» — who opened the app in the last two minutes.
 *
 * Kept in memory on purpose: it is a live signal with nothing worth keeping,
 * a restart costs at most two minutes of «لا أحد الآن», and no student's
 * comings and goings are ever written down.
 */
@Injectable()
export class PresenceService {
  /** studentId → last heartbeat, epoch ms. */
  private readonly lastSeen = new Map<string, number>();

  touch(studentId: string): void {
    this.lastSeen.set(studentId, Date.now());
    if (this.lastSeen.size > 50) this.prune();
  }

  /** Leaving the app (sign-out or the page closed) — gone at once. */
  leave(studentId: string): void {
    this.lastSeen.delete(studentId);
  }

  isOnline(studentId: string): boolean {
    const at = this.lastSeen.get(studentId);
    return at !== undefined && Date.now() - at <= HUB_RULES.onlineWindowMs;
  }

  onlineIds(): string[] {
    const now = Date.now();
    const out: string[] = [];
    for (const [id, at] of this.lastSeen) {
      if (now - at <= HUB_RULES.onlineWindowMs) out.push(id);
    }
    return out;
  }

  private prune(): void {
    const cutoff = Date.now() - HUB_RULES.onlineWindowMs * 3;
    for (const [id, at] of this.lastSeen) {
      if (at < cutoff) this.lastSeen.delete(id);
    }
  }
}
