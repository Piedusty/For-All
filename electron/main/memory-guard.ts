import { app } from 'electron';
import { MemorySnapshot } from '../../shared/types';

export class MemoryGuard {
  private timer: NodeJS.Timeout | null = null;

  getSnapshotNow(
    getInstancePids: () => Array<{ instanceId: string; pid: number }>,
    getShellPid: () => number | null
  ): MemorySnapshot {
    const metrics = app.getAppMetrics();
    const pidToMb = new Map<number, number>();
    let totalKb = 0;
    let privateKb = 0;
    for (const m of metrics) {
      const kb = m.memory?.workingSetSize ?? 0;
      const pkb = m.memory?.privateBytes ?? kb;
      totalKb += kb;
      privateKb += pkb;
      pidToMb.set(m.pid, Math.round(kb / 1024));
    }
    const byInstanceId: Record<string, number> = {};
    for (const { instanceId, pid } of getInstancePids()) {
      if (pid > 0 && pidToMb.has(pid)) {
        byInstanceId[instanceId] = pidToMb.get(pid) || 0;
      }
    }
    const shellPid = getShellPid();
    return {
      totalAppMb: Math.round(totalKb / 1024),
      privateTotalMb: Math.round(privateKb / 1024),
      shellMb: shellPid ? pidToMb.get(shellPid) || 0 : 0,
      byInstanceId,
      updatedAt: Date.now(),
    };
  }

  start(
    intervalMs: number,
    onTick: (snapshot: MemorySnapshot) => void,
    getInstancePids: () => Array<{ instanceId: string; pid: number }>,
    getShellPid: () => number | null
  ): void {
    this.stop();
    const run = () => {
      try {
        onTick(this.getSnapshotNow(getInstancePids, getShellPid));
      } catch {
        // non-fatal
      }
    };
    run();
    this.timer = setInterval(run, intervalMs);
  }

  stop(): void {
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
  }
}
