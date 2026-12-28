function cursor(stateId: string) {
  const [epoch, sequence] = stateId.split(":");
  return { epoch: epoch!, sequence: Number(sequence) };
}
export class SessionVersions {
  private current?: string;
  private baseline = 0;
  private readonly retired = new Set<string>();
  private readonly revisions = new Map<string, number>();
  get epoch() {
    return this.current;
  }
  acceptSnapshot(stateId: string, requestedIn: string | undefined) {
    const { epoch, sequence } = cursor(stateId);
    if (this.current !== epoch) {
      if (this.retired.has(epoch) || requestedIn !== this.current) {
        return false;
      }
      if (this.current !== undefined) {
        this.retired.add(this.current);
      }
      this.current = epoch;
      this.baseline = 0;
      this.revisions.clear();
    }
    if (sequence <= this.baseline) {
      return false;
    }
    this.baseline = sequence;
    for (const [id, revision] of this.revisions) {
      if (revision <= sequence) {
        this.revisions.delete(id);
      }
    }
    return true;
  }
  newerThanSnapshot(id: string) {
    return this.revisions.has(id);
  }
  acceptChange(id: string, stateId: string) {
    const { epoch, sequence } = cursor(stateId);
    if (epoch !== this.current || sequence <= (this.revisions.get(id) ?? this.baseline)) {
      return false;
    }
    this.revisions.set(id, sequence);
    return true;
  }
}
