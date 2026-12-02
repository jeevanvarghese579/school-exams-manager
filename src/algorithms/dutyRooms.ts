import type { Room } from "../models";
import { roomSeats } from "./seating";

/** Rooms that receive at least one student when seats fill in room order. */
export function occupiedRoomIdsForCandidateCount(
  rooms: Room[],
  candidateCount: number,
) {
  if (candidateCount <= 0) return new Set<string>();
  return new Set(
    roomSeats(rooms)
      .slice(0, candidateCount)
      .map((seat) => seat.roomId),
  );
}
