import * as XLSX from "xlsx";
import type { ClassGroup, Project, Room, TimetableEntry } from "./models";
import { uid } from "./models";

type SheetRow = Record<string, unknown>;

const text = (value: unknown) => String(value ?? "").trim();
const number = (value: unknown, fallback: number) => {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : fallback;
};
const boolean = (value: unknown, fallback = true) => {
  if (typeof value === "boolean") return value;
  const normalized = text(value).toLowerCase();
  if (["yes", "true", "1", "active"].includes(normalized)) return true;
  if (["no", "false", "0", "inactive"].includes(normalized)) return false;
  return fallback;
};
const date = (value: unknown) => {
  if (value instanceof Date) return value.toISOString().slice(0, 10);
  if (typeof value === "number") {
    const parsed = XLSX.SSF.parse_date_code(value);
    if (parsed)
      return `${parsed.y}-${String(parsed.m).padStart(2, "0")}-${String(parsed.d).padStart(2, "0")}`;
  }
  const raw = text(value);
  const iso = raw.match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/);
  if (iso)
    return `${iso[1]}-${iso[2].padStart(2, "0")}-${iso[3].padStart(2, "0")}`;
  const local = raw.match(/^(\d{1,2})[/-](\d{1,2})[/-](\d{4})$/);
  return local
    ? `${local[3]}-${local[2].padStart(2, "0")}-${local[1].padStart(2, "0")}`
    : raw;
};
const safeName = (value: string) =>
  value.replace(/[<>:"/\\|?*]+/g, "-").trim() || "school-exams";
const rows = (workbook: XLSX.WorkBook, name: string) => {
  const sheet = workbook.Sheets[name];
  return sheet
    ? XLSX.utils.sheet_to_json<SheetRow>(sheet, { defval: "", raw: true })
    : [];
};
const addSheet = (
  workbook: XLSX.WorkBook,
  name: string,
  data: SheetRow[],
  widths: number[],
) => {
  const sheet = XLSX.utils.json_to_sheet(data);
  sheet["!cols"] = widths.map((wch) => ({ wch }));
  XLSX.utils.book_append_sheet(workbook, sheet, name);
};

export function exportClassesWorkbook(project: Project) {
  const workbook = XLSX.utils.book_new();
  addSheet(
    workbook,
    "Classes",
    project.classes.map((group) => ({
      Class: group.name,
      "Student Count": group.studentCount,
      "Roll Start": group.rollStart,
      "Roll Prefix": group.rollPrefix ?? "",
      "Class Teacher": group.teacher ?? "",
      Active: group.active ? "Yes" : "No",
    })),
    [24, 16, 14, 14, 24, 10],
  );
  addSheet(
    workbook,
    "Subjects & Exam Dates",
    project.classes.flatMap((group) =>
      (group.subjects ?? []).map((subject) => {
        const exam = project.timetable.find(
          (entry) =>
            entry.classId === group.id &&
            (entry.subjectId === subject.id ||
              (!entry.subjectId && entry.subject === subject.name)),
        );
        return {
          Class: group.name,
          Subject: subject.name,
          Type: subject.type === "second-language" ? "Second Language" : "Normal",
          "Exam Date": exam?.date ?? "",
          Session: exam?.session ?? "",
          "Subject Code": exam?.subjectCode ?? "",
        };
      }),
    ),
    [24, 30, 18, 14, 18, 16],
  );
  addSheet(
    workbook,
    "Second Languages",
    project.languages.map((language) => ({ Language: language })),
    [30],
  );
  addSheet(
    workbook,
    "Language Ranges",
    project.classes.flatMap((group) =>
      (group.languageRanges ?? []).map((range) => ({
        Class: group.name,
        Language: range.language,
        "Roll Numbers": range.rolls ?? "",
        "From Roll": range.fromRoll,
        "To Roll": range.toRoll,
      })),
    ),
    [24, 26, 40, 14, 14],
  );
  XLSX.writeFile(workbook, `${safeName(project.name)}-classes-subjects-exams.xlsx`);
}

export async function importClassesWorkbook(file: File, project: Project) {
  const workbook = XLSX.read(await file.arrayBuffer(), {
    type: "array",
    cellDates: true,
  });
  const classRows = rows(workbook, "Classes");
  if (!classRows.length)
    throw new Error('The workbook needs a "Classes" sheet with at least one row.');

  const classes = project.classes.map((group) => ({ ...group }));
  for (const row of classRows) {
    const name = text(row.Class);
    if (!name) continue;
    const index = classes.findIndex(
      (group) => group.name.trim().toLowerCase() === name.toLowerCase(),
    );
    const existing = index >= 0 ? classes[index] : undefined;
    const next: ClassGroup = {
      id: existing?.id ?? uid(),
      name,
      studentCount: Math.max(0, number(row["Student Count"], existing?.studentCount ?? 0)),
      rollStart: Math.max(0, number(row["Roll Start"], existing?.rollStart ?? 1)),
      rollPrefix: text(row["Roll Prefix"]) || existing?.rollPrefix,
      teacher: text(row["Class Teacher"]) || existing?.teacher,
      active: boolean(row.Active, existing?.active ?? true),
      languageCounts: existing?.languageCounts ?? {},
      languageRanges: existing?.languageRanges ?? [],
      subjects: existing?.subjects ?? [],
    };
    if (index >= 0) classes[index] = next;
    else classes.push(next);
  }

  const timetable = project.timetable.map((entry) => ({ ...entry }));
  const importedSessions = new Set(project.exam.sessions);
  const subjectRows = rows(workbook, "Subjects & Exam Dates");
  for (const row of subjectRows.length
    ? subjectRows
    : rows(workbook, "Subjects & Exams")) {
    const className = text(row.Class);
    const subjectName = text(row.Subject);
    if (!className || !subjectName) continue;
    const group = classes.find(
      (item) => item.name.trim().toLowerCase() === className.toLowerCase(),
    );
    if (!group) continue;
    const type = /second|language/i.test(text(row.Type))
      ? ("second-language" as const)
      : ("normal" as const);
    let subject = (group.subjects ?? []).find(
      (item) =>
        item.name.trim().toLowerCase() === subjectName.toLowerCase() &&
        item.type === type,
    );
    if (!subject) {
      subject = { id: uid(), name: subjectName, type };
      group.subjects = [...(group.subjects ?? []), subject];
    }
    const examDate = date(row["Exam Date"]);
    const session = text(row.Session);
    if (!examDate || !session) continue;
    importedSessions.add(session);
    const existingIndex = timetable.findIndex(
      (entry) =>
        entry.classId === group.id &&
        (entry.subjectId === subject.id ||
          (!entry.subjectId && entry.subject === subjectName)),
    );
    const next: TimetableEntry = {
      id: existingIndex >= 0 ? timetable[existingIndex].id : uid(),
      classId: group.id,
      subjectId: subject.id,
      subject: type === "second-language" ? "Second Language" : subjectName,
      subjectCode: text(row["Subject Code"]) || undefined,
      date: examDate,
      session,
      type: type === "second-language" ? "language" : "normal",
    };
    if (existingIndex >= 0) timetable[existingIndex] = next;
    else timetable.push(next);
  }

  const languages = new Set(project.languages);
  for (const row of rows(workbook, "Second Languages")) {
    const language = text(row.Language);
    if (language) languages.add(language);
  }

  const rangesByClass = new Map<string, NonNullable<ClassGroup["languageRanges"]>>();
  for (const row of rows(workbook, "Language Ranges")) {
    const className = text(row.Class);
    const language = text(row.Language);
    if (!className || !language) continue;
    const group = classes.find(
      (item) => item.name.trim().toLowerCase() === className.toLowerCase(),
    );
    if (!group) continue;
    languages.add(language);
    const ranges = rangesByClass.get(group.id) ?? [];
    const fromRoll = Math.max(0, number(row["From Roll"], group.rollStart));
    const toRoll = Math.max(fromRoll, number(row["To Roll"], fromRoll));
    ranges.push({
      id: uid(),
      language,
      fromRoll,
      toRoll,
      rolls: text(row["Roll Numbers"]) || undefined,
    });
    rangesByClass.set(group.id, ranges);
  }
  for (const group of classes) {
    const importedRanges = rangesByClass.get(group.id);
    if (importedRanges) group.languageRanges = importedRanges;
  }

  return {
    classes,
    timetable,
    sessions: [...importedSessions],
    languages: [...languages],
  };
}

export function exportRoomsWorkbook(project: Project) {
  const workbook = XLSX.utils.book_new();
  addSheet(
    workbook,
    "Rooms",
    project.rooms.map((room) => ({
      Room: room.name,
      Building: room.building ?? "",
      Floor: room.floor ?? "",
      "Bench Rows": room.rows,
      "Bench Columns": room.columns,
      "Students Per Bench": room.seatsPerBench,
      "Teacher Table": room.teacherTablePosition ?? "front-center",
      Active: room.active ? "Yes" : "No",
      "Disabled Seat IDs": room.disabled.join(", "),
      Notes: room.notes ?? "",
    })),
    [22, 20, 12, 14, 16, 20, 18, 10, 45, 30],
  );
  XLSX.writeFile(workbook, `${safeName(project.name)}-rooms.xlsx`);
}

export async function importRoomsWorkbook(file: File, project: Project) {
  const workbook = XLSX.read(await file.arrayBuffer(), { type: "array" });
  const roomRows = rows(workbook, "Rooms");
  if (!roomRows.length)
    throw new Error('The workbook needs a "Rooms" sheet with at least one row.');
  const rooms = project.rooms.map((room) => ({ ...room }));
  for (const row of roomRows) {
    const name = text(row.Room);
    if (!name) continue;
    const index = rooms.findIndex(
      (room) => room.name.trim().toLowerCase() === name.toLowerCase(),
    );
    const existing = index >= 0 ? rooms[index] : undefined;
    const table = text(row["Teacher Table"]);
    const teacherTablePosition: Room["teacherTablePosition"] = [
      "front-left",
      "front-center",
      "front-right",
    ].includes(table)
      ? (table as Room["teacherTablePosition"])
      : existing?.teacherTablePosition ?? "front-center";
    const next: Room = {
      id: existing?.id ?? uid(),
      name,
      building: text(row.Building) || existing?.building,
      floor: text(row.Floor) || existing?.floor,
      rows: Math.max(1, number(row["Bench Rows"], existing?.rows ?? 4)),
      columns: Math.max(1, number(row["Bench Columns"], existing?.columns ?? 5)),
      seatsPerBench: Math.max(
        1,
        number(row["Students Per Bench"], existing?.seatsPerBench ?? 2),
      ),
      teacherTablePosition,
      active: boolean(row.Active, existing?.active ?? true),
      disabled: text(row["Disabled Seat IDs"])
        .split(/[,;\n]+/)
        .map((item) => item.trim())
        .filter(Boolean),
      notes: text(row.Notes) || existing?.notes,
    };
    if (index >= 0) rooms[index] = next;
    else rooms.push(next);
  }
  return rooms;
}
