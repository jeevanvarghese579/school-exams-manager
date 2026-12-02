import { describe, expect, it } from "vitest";
import type { Room } from "../models";
import { occupiedRoomIdsForCandidateCount } from "./dutyRooms";

const room = (id: string, active = true): Room => ({
  id,
  name: id,
  rows: 1,
  columns: 2,
  seatsPerBench: 2,
  disabled: [],
  active,
});

describe("occupied duty rooms", () => {
  it("uses only rooms that contain students", () => {
    expect([
      ...occupiedRoomIdsForCandidateCount(
        [room("a"), room("b"), room("c")],
        5,
      ),
    ]).toEqual(["a", "b"]);
  });

  it("returns no rooms when a session has no candidates", () => {
    expect(occupiedRoomIdsForCandidateCount([room("a")], 0).size).toBe(0);
  });

  it("ignores inactive rooms and disabled seats", () => {
    const first = room("a");
    first.disabled = ["a:0:0:0", "a:0:0:1", "a:0:1:0"];
    expect([
      ...occupiedRoomIdsForCandidateCount(
        [first, room("inactive", false), room("b")],
        2,
      ),
    ]).toEqual(["a", "b"]);
  });
});
