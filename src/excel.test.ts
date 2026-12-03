import { describe, expect, it } from "vitest";
import * as XLSX from "xlsx";
import {
  createTeacherDutiesWorkbook,
  importClassesWorkbook,
  importRoomsWorkbook,
  importTeacherDutiesWorkbook,
} from "./excel";
import { emptyProject } from "./models";

const workbookFile = (sheets: Record<string, Record<string, unknown>[]>) => {
  const workbook = XLSX.utils.book_new();
  for (const [name, data] of Object.entries(sheets))
    XLSX.utils.book_append_sheet(
      workbook,
      XLSX.utils.json_to_sheet(data),
      name,
    );
  const content = XLSX.write(workbook, { type: "array", bookType: "xlsx" });
  return { arrayBuffer: async () => content } as File;
};

describe("Excel import", () => {
  it("imports classes, subjects, exam dates, languages, and ranges", async () => {
    const imported = await importClassesWorkbook(
      workbookFile({
        Classes: [
          {
            Class: "10 A",
            "Student Count": 35,
            "Roll Start": 1,
            Active: "Yes",
          },
        ],
        "Subjects & Exam Dates": [
          {
            Class: "10 A",
            Subject: "Mathematics",
            Type: "Normal",
            "Exam Date": "2026-12-10",
            Session: "Forenoon",
          },
        ],
        "Second Languages": [{ Language: "Malayalam" }, { Language: "Hindi" }],
        "Language Ranges": [
          {
            Class: "10 A",
            Language: "Malayalam",
            "From Roll": 1,
            "To Roll": 20,
            "Roll Numbers": "1-5, 8, 10-20",
          },
        ],
      }),
      emptyProject(),
    );

    expect(imported.classes[0].name).toBe("10 A");
    expect(imported.classes[0].subjects?.[0].name).toBe("Mathematics");
    expect(imported.timetable[0]).toMatchObject({
      date: "2026-12-10",
      session: "Forenoon",
      subject: "Mathematics",
    });
    expect(imported.languages).toEqual(["Malayalam", "Hindi"]);
    expect(imported.classes[0].languageRanges).toEqual([
      expect.objectContaining({
        language: "Malayalam",
        fromRoll: 1,
        toRoll: 20,
        rolls: "1-5, 8, 10-20",
      }),
    ]);
  });

  it("keeps compatibility with the former subject sheet name", async () => {
    const imported = await importClassesWorkbook(
      workbookFile({
        Classes: [{ Class: "9 B", "Student Count": 30 }],
        "Subjects & Exams": [
          {
            Class: "9 B",
            Subject: "Science",
            Type: "Normal",
            "Exam Date": "2026-12-11",
            Session: "Afternoon",
          },
        ],
      }),
      emptyProject(),
    );

    expect(imported.timetable[0]).toMatchObject({ subject: "Science" });
  });

  it("imports and merges rooms by name", async () => {
    const project = emptyProject();
    project.rooms = [
      {
        id: "existing",
        name: "Room 1",
        rows: 2,
        columns: 2,
        seatsPerBench: 2,
        disabled: [],
        active: true,
      },
    ];
    const rooms = await importRoomsWorkbook(
      workbookFile({
        Rooms: [
          {
            Room: "Room 1",
            "Bench Rows": 4,
            "Bench Columns": 5,
            "Students Per Bench": 2,
            Active: "Yes",
          },
        ],
      }),
      project,
    );

    expect(rooms).toHaveLength(1);
    expect(rooms[0]).toMatchObject({ id: "existing", rows: 4, columns: 5 });
  });

  it("exports and imports teachers, leave dates, and duty allotments", async () => {
    const project = emptyProject();
    project.rooms = [
      {
        id: "room-1",
        name: "Hall A",
        rows: 2,
        columns: 2,
        seatsPerBench: 2,
        disabled: [],
        active: true,
      },
    ];
    const imported = await importTeacherDutiesWorkbook(
      workbookFile({
        Teachers: [{ Teacher: "Anitha", Department: "Science" }],
        "Leave Dates": [
          { Teacher: "Anitha", "Leave Date": "2026-12-10" },
        ],
        "Duty Allotment": [
          {
            Date: "2026-12-11",
            Session: "Forenoon",
            Room: "Hall A",
            Slot: 1,
            "Duty Share": 1,
            Teacher: "Anitha",
          },
        ],
      }),
      project,
    );

    expect(imported.teachers[0]).toMatchObject({
      name: "Anitha",
      department: "Science",
      unavailable: ["2026-12-10"],
    });
    expect(imported.dutyAssignments[0]).toMatchObject({
      date: "2026-12-11",
      session: "Forenoon",
      roomId: "room-1",
      teacherId: imported.teachers[0].id,
    });

    const exportedProject = {
      ...project,
      teachers: imported.teachers,
      dutyAssignments: imported.dutyAssignments,
    };
    const workbook = createTeacherDutiesWorkbook(exportedProject);
    expect(workbook.SheetNames).toEqual([
      "Teachers",
      "Leave Dates",
      "Duty Allotment",
    ]);
    expect(
      XLSX.utils.sheet_to_json(workbook.Sheets["Leave Dates"]),
    ).toEqual([
      { Teacher: "Anitha", "Leave Date": "2026-12-10", Session: "" },
    ]);
  });
});
