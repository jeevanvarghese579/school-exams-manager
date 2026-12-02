import { describe, expect, it } from "vitest";
import * as XLSX from "xlsx";
import { importClassesWorkbook, importRoomsWorkbook } from "./excel";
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
  it("imports classes, subjects, exam dates, and sessions", async () => {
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
        "Subjects & Exams": [
          {
            Class: "10 A",
            Subject: "Mathematics",
            Type: "Normal",
            "Exam Date": "2026-12-10",
            Session: "Forenoon",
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
});
