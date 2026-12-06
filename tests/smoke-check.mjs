import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { spawnSync } from "node:child_process";

const read = (p) => readFileSync(new URL(p, import.meta.url), "utf8");
const index = read("../index.html");
const student = read("../student.html");
const cloud = read("../firebase-cloud.js");
const config = read("../firebase-config.js");
const rules = read("../firestore.rules");

function syntaxCheck(source, label) {
  const result = spawnSync(process.execPath, ["--check", "--input-type=module"], {
    input: source, encoding: "utf8"
  });
  assert.equal(result.status, 0, label + " syntax error:\n" + result.stderr);
}
function checkScripts(html, label) {
  const blocks = [...html.matchAll(/<script\b[^>]*>([\s\S]*?)<\/script>/gi)];
  assert.ok(blocks.length, label + " must contain an inline script");
  blocks.forEach((m, i) => syntaxCheck(m[1], label + " script " + (i + 1)));
}
function duplicateIds(html) {
  const ids = [...html.matchAll(/\bid=["']([^"']+)["']/g)].map(m => m[1]);
  return ids.filter((id, i) => ids.indexOf(id) !== i);
}
checkScripts(index, "Teacher portal");
checkScripts(student, "Student portal");
syntaxCheck(cloud, "Firebase module");
syntaxCheck(config, "Firebase config");
assert.deepEqual([...new Set(duplicateIds(index))], [], "Teacher portal has duplicate element IDs");
assert.deepEqual([...new Set(duplicateIds(student))], [], "Student portal has duplicate element IDs");

// Regression: the recognition loop reads t.student, so class templates must
// wrap each student record rather than passing raw records directly.
assert.match(index, /classTemplates=roster\.filter\(s=>Array\.isArray\(s\.descriptors\)[\s\S]*?\.map\(student=>\(\{student\}\)\)/);
assert.match(index, /const samples=\(t\.student\.descriptors\|\|\[\]\)/);
const scanStart = index.indexOf("async function scan(){");
const scanEnd = index.indexOf("\nfunction showEvents(){", scanStart);
assert.ok(scanStart >= 0 && scanEnd > scanStart, "Live face scan function exists");
const scan = index.slice(scanStart, scanEnd);
assert.ok(scan.indexOf("paint(b,'Face detected'") < scan.indexOf("const ranked=classTemplates.map"), "Face boxes are drawn before identity matching");
assert.match(scan, /scoreThreshold:\.15/);
assert.match(scan, /detectAllFaces\(v/);
assert.match(index, /if\(stream\)\$\('startBtn'\)\.disabled=false/);
assert.match(index, /'P':'A'/, "Stopping attendance must finalize absent students");
assert.match(index, /function renderAnalytics\(/);
assert.match(index, /function renderReports\(/);
assert.match(index, /Teacher account created\. Give this Firebase UID/);
assert.match(student, /loginBtn/);
assert.match(cloud, /export async function loginStudent/);
assert.match(cloud, /export async function saveTeacher/);
assert.match(cloud, /async function syncStudentAccountMappings/);
assert.match(cloud, /await syncStudentAccountMappings\(uid,data\)/);
assert.match(cloud, /callbacks\.onProfile/);
assert.match(cloud, /callbacks\.onClasses/);
assert.match(student, /announcePresent\(/);
assert.match(student, /onNotifications:value=>/);
assert.match(rules, /match \/notifications\/\{notificationId\}[\s\S]*?allow read: if signedIn\(\) && \(request\.auth\.uid == uid \|\|/);
assert.ok(rules.includes("match /{document=**} { allow read, write: if false; }"), "Firestore must retain default-deny rules");

console.log("SmartClass static smoke checks passed.");
console.log("- Teacher and student scripts parse");
console.log("- Firebase modules parse");
console.log("- No duplicate HTML IDs");
console.log("- Face-template mapping regression covered");
console.log("- Face overlay and multi-sensitivity detector fallback covered");
console.log("- Attendance finalization, analytics and reports present");
console.log("- Firebase auth/data and default-deny rules present");
