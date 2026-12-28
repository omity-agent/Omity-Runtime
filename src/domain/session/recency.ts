interface SessionTimes {
  createdAt: number;
  updatedAt: number;
}
export function compareRecency(left: SessionTimes, right: SessionTimes) {
  return right.updatedAt - left.updatedAt || right.createdAt - left.createdAt;
}
