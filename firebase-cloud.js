import { firebaseConfig } from "./firebase-config.js";
import { initializeApp, deleteApp } from "https://www.gstatic.com/firebasejs/10.14.1/firebase-app.js";
import {
  getAuth, createUserWithEmailAndPassword, signInWithEmailAndPassword,
  signOut, updateProfile, deleteUser, onAuthStateChanged
} from "https://www.gstatic.com/firebasejs/10.14.1/firebase-auth.js";
import {
  getFirestore, doc, getDoc, setDoc, deleteDoc, collection, getDocs,
  writeBatch, query, where, serverTimestamp, onSnapshot, updateDoc
} from "https://www.gstatic.com/firebasejs/10.14.1/firebase-firestore.js";
import { getStorage, ref as storageRef, uploadBytes, getBlob, deleteObject } from "https://www.gstatic.com/firebasejs/10.14.1/firebase-storage.js";

const app = initializeApp(firebaseConfig);
const auth = getAuth(app);
// Keep student sign-ins isolated from the teacher dashboard, even across tabs.
const studentApp = initializeApp(firebaseConfig,"msu-student-portal");
const studentAuth = getAuth(studentApp);
const store = getFirestore(app);
const studentStore = getFirestore(studentApp);
const storage = getStorage(app);
const studentStorage = getStorage(studentApp);
const WEB_PUSH_VAPID_KEY = "BOy-Y6NFadp6hd1l3UqxN1l5E6_T2tYe67APQ6rNsZkGv1fwFoPM708QIRqoy15Alsv7mNz1-z1_ROx30URoJ6g";
const empty = () => ({classes:[],students:[],sessions:[],attendance:{},leaveApplications:[],notifications:[]});
const ref = (uid, group) => collection(store, "teacherData", uid, group);
const plain = x => JSON.parse(JSON.stringify(x));
const norm = x => String(x ?? "").normalize("NFKC").trim().toLowerCase().replace(/\s+/g," ");

// Firebase Auth may still be restoring its persisted session when the
// dashboard starts. Wait for the first resolved auth state before checking it.
function requireTeacherSession(uid){
  return new Promise((resolve,reject)=>{
    let settled=false,unsubscribe=()=>{};
    const finish=(error,user)=>{
      if(settled)return;settled=true;clearTimeout(timer);unsubscribe();
      if(error)reject(error);else resolve(user);
    };
    const timer=setTimeout(()=>finish(new Error("Firebase sign-in is still loading. Please refresh and sign in again.")),10000);
    unsubscribe=onAuthStateChanged(auth,user=>{
      if(user?.uid===uid)finish(null,user);
      else if(user)finish(new Error("The signed-in account does not match this teacher account. Please sign out and sign in again."));
      else finish(new Error("Teacher session is not active. Please sign out, sign in again, and retry."));
    },error=>finish(error));
  });
}
async function digest(s) {
  const bytes = new TextEncoder().encode(norm(s));
  const hash = await crypto.subtle.digest("SHA-256", bytes);
  return [...new Uint8Array(hash)].map(x=>x.toString(16).padStart(2,"0")).join("");
}
async function studentAlias(className, roll) {
  return (await digest(norm(className)+"|"+norm(roll)))+"@students.msu.edu";
}
async function syncGroup(uid, group, items, key="id") {
  const col = ref(uid, group), old = await getDocs(col);
  const keep = new Set(items.map(x=>String(x[key])));
  let batch = writeBatch(store), count = 0;
  for (const d of old.docs) if (!keep.has(d.id)) {
    if(group==="students" && d.data().authUid) batch.delete(doc(store,"studentAccounts",String(d.data().authUid)));
    batch.delete(d.ref); count++;
    if (count===450) { await batch.commit(); batch=writeBatch(store); count=0; }
  }
  for (const item of items) {
    const value = {...plain(item)};
    if (group==="students") {
      delete value.portalPassword;
      // Firestore rejects arrays nested inside arrays. Store face samples as
      // a map of flat descriptor arrays, then restore the array shape on load.
      if (Array.isArray(value.descriptors)) {
        value.descriptors = Object.fromEntries(value.descriptors.map((sample,index)=>[String(index),sample]));
      }
    }
    batch.set(doc(col,String(item[key])), value); count++;
    if (count===450) { await batch.commit(); batch=writeBatch(store); count=0; }
  }
  if(count) await batch.commit();
}
async function syncStudentNotifications(uid,data){
  for(const student of (data.students||[])){
    if(!student.authUid) continue;
    const col=collection(store,"studentAccounts",String(student.authUid),"notifications");
    const old=await getDocs(col), items=(data.notifications||[]).filter(n=>String(n.studentId)===String(student.id));
    const keep=new Set([...items.map(n=>String(n.id)),...old.docs.filter(d=>d.data().type==="enrollment").map(d=>d.id)]);
    let batch=writeBatch(store),count=0;
    for(const d of old.docs) if(!keep.has(d.id)){batch.delete(d.ref);count++;}
    for(const item of items){batch.set(doc(col,String(item.id)),plain(item));count++;}
    if(count) await batch.commit();
  }
}
async function syncStudentAttendance(student,data){
  if(!student.authUid) return;
  const col=collection(store,"studentAccounts",String(student.authUid),"attendance");
  const days=data.attendance?.[student.classId]||{};
  const items=Object.entries(days).map(([date,records])=>({
    id:String(date),date:String(date),classId:String(student.classId),
    status:records?.[String(student.roll)]||"A"
  }));
  const old=await getDocs(col),keep=new Set(items.map(x=>x.id));
  let batch=writeBatch(store),count=0;
  for(const d of old.docs) if(!keep.has(d.id)){batch.delete(d.ref);count++;}
  for(const item of items){batch.set(doc(col,item.id),{date:item.date,classId:item.classId,status:item.status});count++;}
  if(count) await batch.commit();
}
async function syncPublic(uid, data) {
  const current = await getDocs(collection(store,"publicClasses"));
  const active = new Set(data.classes.map(c=>String(c.id)));
  let batch=writeBatch(store), n=0;
  for(const d of current.docs) if(d.data().teacherUid===uid && !active.has(d.id)){
    batch.set(d.ref,{active:false,teacherUid:uid,updatedAt:serverTimestamp()},{merge:true}); n++;
  }
  for(const c of data.classes){
    const roster=data.students.filter(s=>s.classId===c.id);
    const sessions=Object.entries(data.attendance?.[c.id]||{});
    batch.set(doc(store,"publicClasses",String(c.id)),{
      classId:String(c.id),name:c.name,teacherUid:uid,enrollmentCode:String(c.enrollmentCode||""),active:true,
      studentCount:roster.length,sessionCount:sessions.length,updatedAt:serverTimestamp()
    },{merge:true}); n++;
    const oldStudents=await getDocs(collection(store,"publicClasses",String(c.id),"students"));
    for(const d of oldStudents.docs){batch.delete(d.ref);n++;}
    const oldAttendance=await getDocs(collection(store,"publicClasses",String(c.id),"attendance"));
    const keepDates=new Set(sessions.map(([date])=>String(date)));
    for(const d of oldAttendance.docs) if(!keepDates.has(d.id)){batch.delete(d.ref);n++;}
    for(const [date,records] of sessions){
      const vals=Object.values(records||{});
      const presentCount=vals.filter(v=>v==="P").length;
      const absentCount=vals.filter(v=>v==="A").length;
      const totalCount=presentCount+absentCount;
      batch.set(doc(store,"publicClasses",String(c.id),"attendance",String(date)),{
        date:String(date),presentCount,absentCount,totalCount,
        attendanceRate:totalCount?100*presentCount/totalCount:0,
        updatedAt:serverTimestamp()
      }); n++;
    }
    if(n>=400){await batch.commit();batch=writeBatch(store);n=0;}
  }
  if(n) await batch.commit();
}
export async function registerTeacher(name,email,password){
  const cred=await createUserWithEmailAndPassword(auth,email.trim().toLowerCase(),password);
  await updateProfile(cred.user,{displayName:name.trim()});
  return cred.user;
}
export async function loginTeacher(email,password){
  const cred=await signInWithEmailAndPassword(auth,email.trim().toLowerCase(),password);
  const profile=await getDoc(doc(store,"teacherProfiles",cred.user.uid));
  if(!profile.exists() || profile.data().role!=="teacher" || profile.data().active!==true){
    await signOut(auth);
    throw new Error("Your teacher account is created, but it has not been activated by the university administrator yet. Ask the administrator to add your Firebase Auth UID to teacherProfiles.");
  }
  return cred.user;
}
export async function logout(){ await signOut(auth); }
export async function loadTeacher(uid){
  const profile=await getDoc(doc(store,"teacherProfiles",uid));
  if(!profile.exists() || profile.data().role!=="teacher" || profile.data().active!==true) throw new Error("Teacher access is not active.");
  const groups=["classes","students","sessions","notifications"];
  const vals=await Promise.all(groups.map(g=>getDocs(ref(uid,g))));
  const out=empty();
  groups.forEach((g,i)=>out[g]=vals[i].docs.map(d=>{
    const item={id:d.id,...d.data()};
    if(g==="students" && item.descriptors && !Array.isArray(item.descriptors)) {
      item.descriptors=Object.keys(item.descriptors).sort((a,b)=>Number(a)-Number(b)).map(k=>item.descriptors[k]);
    }
    return item;
  }));
  const owned=await getDocs(query(collection(store,"publicClasses"),where("teacherUid","==",uid)));
  for(const cls of owned.docs){
    const leaves=await getDocs(collection(store,"publicClasses",cls.id,"leaveApplications"));
    out.leaveApplications.push(...leaves.docs.map(d=>({id:d.id,...d.data()})));
  }
  const att=await getDocs(ref(uid,"attendance"));
  for(const d of att.docs){const v=d.data();out.attendance[v.classId] ||= {};out.attendance[v.classId][v.date]=v.records||{};}
  return out;
}
export async function loadTeacherLeaveApplications(teacherUid){
  if(!teacherUid) throw new Error("Teacher account ID is missing.");
  await requireTeacherSession(teacherUid);
  const owned=await getDocs(query(collection(store,"publicClasses"),where("teacherUid","==",teacherUid)));
  const rows=await Promise.all(owned.docs.map(async cls=>{
    const snap=await getDocs(collection(store,"publicClasses",cls.id,"leaveApplications"));
    return snap.docs.map(d=>({id:d.id,...d.data(),classId:cls.id}));
  }));
  return rows.flat().sort((a,b)=>{
    const ta=a.submittedAt?.toMillis?.()||Date.parse(a.submittedAt||0)||0;
    const tb=b.submittedAt?.toMillis?.()||Date.parse(b.submittedAt||0)||0;
    return tb-ta;
  });
}
export async function watchTeacherLeaveApplications(teacherUid,callbacks={}){
  if(!teacherUid) throw new Error("Teacher account ID is missing.");
  await requireTeacherSession(teacherUid);
  const stops=new Map();let closed=false;
  const publish=()=>{
    if(closed)return;
    const all=[];
    for(const list of stops.values()) if(Array.isArray(list.items)) all.push(...list.items);
    all.sort((a,b)=>{
      const ta=a.submittedAt?.toMillis?.()||Date.parse(a.submittedAt||0)||0;
      const tb=b.submittedAt?.toMillis?.()||Date.parse(b.submittedAt||0)||0;
      return tb-ta;
    });
    callbacks.onChange?.(all);
  };
  const stopParents=onSnapshot(query(collection(store,"publicClasses"),where("teacherUid","==",teacherUid)),snap=>{
    const active=new Set(snap.docs.map(d=>d.id));
    for(const [id,item] of stops) if(!active.has(id)){item.stop();stops.delete(id);}
    for(const cls of snap.docs) if(!stops.has(cls.id)){
      const item={items:[],stop:null};
      item.stop=onSnapshot(collection(store,"publicClasses",cls.id,"leaveApplications"),sub=>{
        item.items=sub.docs.map(d=>({id:d.id,...d.data(),classId:cls.id}));
        publish();
      },err=>callbacks.onError?.(err));
      stops.set(cls.id,item);
    }
    publish();
  },err=>callbacks.onError?.(err));
  return ()=>{closed=true;stopParents();for(const item of stops.values())item.stop();stops.clear();};
}
async function syncStudentAccountMappings(teacherUid,data){
  const classes=data.classes||[];
  for(const student of (data.students||[])){
    if(!student.authUid) continue;
    const cls=classes.find(item=>String(item.id)===String(student.classId));
    await setDoc(doc(store,"studentAccounts",String(student.authUid)),{
      studentUid:String(student.authUid),
      teacherUid,
      studentId:String(student.id),
      classId:String(student.classId),
      className:String(cls?.name||student.className||""),
      roll:String(student.roll),
      name:String(student.name),
      updatedAt:serverTimestamp()
    },{merge:true});
  }
}
let saveQueue=Promise.resolve();
async function saveStep(name, task){
  try { await task(); }
  catch(error) {
    const detail=error?.message||String(error);
    throw new Error("Cloud sync failed during "+name+": "+detail);
  }
}
export async function saveTeacher(uid,data){
  saveQueue=saveQueue.catch(()=>{}).then(async()=>{
    await saveStep("teacher classes",()=>syncGroup(uid,"classes",data.classes||[]));
    await saveStep("teacher students",()=>syncGroup(uid,"students",data.students||[]));
    await saveStep("teacher sessions",()=>syncGroup(uid,"sessions",data.sessions||[]));
    await saveStep("teacher notifications",()=>syncGroup(uid,"notifications",data.notifications||[]));
    const attendance=[];
    for(const [classId,days] of Object.entries(data.attendance||{}))
      for(const [date,records] of Object.entries(days||{}))
        attendance.push({id:String(classId)+"__"+String(date),classId,date,records:plain(records)});
    await saveStep("teacher attendance records",()=>syncGroup(uid,"attendance",attendance));
    await saveStep("student account profiles",()=>syncStudentAccountMappings(uid,data));
    await saveStep("public class records",()=>syncPublic(uid,data));
    await saveStep("student attendance mirrors",()=>Promise.all((data.students||[]).map(student=>syncStudentAttendance(student,data))));
    await saveStep("student notification mirrors",()=>syncStudentNotifications(uid,data));
  });
  return saveQueue;
}
export async function createStudentAccount({className,roll,password,student,teacherUid}){
  const email=await studentAlias(className,roll);
  const secondary=initializeApp(firebaseConfig,"student-create-"+Date.now());
  const secondaryAuth=getAuth(secondary);
  try{
    const cred=await createUserWithEmailAndPassword(secondaryAuth,email,password);
    try{
      await setDoc(doc(store,"studentAccounts",cred.user.uid),{
        studentUid:cred.user.uid,teacherUid,classId:student.classId,studentId:student.id,
        className:String(className),roll:String(roll),name:String(student.name),aliasVersion:1,
        createdAt:serverTimestamp()
      });
      return cred.user.uid;
    }catch(error){
      await deleteUser(cred.user).catch(()=>{});
      throw error;
    }
  } finally {
    await signOut(secondaryAuth).catch(()=>{});
    await deleteApp(secondary).catch(()=>{});
  }
}
export async function loginStudent(className,roll,password){
  const email=await studentAlias(className,roll);
  const cred=await signInWithEmailAndPassword(studentAuth,email,password);
  const snap=await getDoc(doc(studentStore,"studentAccounts",cred.user.uid));
  if(!snap.exists()){await signOut(studentAuth);throw new Error("Student account mapping was not found. Ask your teacher to check your registration.");}
  const mapping=snap.data();
  if(mapping.enrollmentStatus==="rejected"){await signOut(studentAuth);throw new Error("Your enrollment request was rejected. Please contact your teacher.");}
  if(norm(mapping.className)!==norm(className)||norm(mapping.roll)!==norm(roll)){
    await signOut(studentAuth);throw new Error("Class or roll number does not match this student account.");
  }
  return {user:cred.user,mapping};
}
export async function loadStudentData(mapping){
  const user=studentAuth.currentUser;
  if(!user) throw new Error("Your student session has expired. Please log in again.");
  if(!mapping?.classId || mapping.roll==null) throw new Error("Student profile is incomplete. Ask your teacher to check your account.");
  if(mapping.studentUid && mapping.studentUid!==user.uid) throw new Error("This student profile does not belong to the signed-in account.");
  const classesSnap=await getDocs(query(collection(studentStore,"publicClasses"),where("active","==",true)));
  const classes=classesSnap.docs.map(d=>({id:d.id,...d.data()}));
  // Load class summaries and the student's private records concurrently so a
  // large class directory does not leave the portal waiting on sequential reads.
  const classDetails=await Promise.all(classes.map(async cls=>{
    const attendanceSnap=await getDocs(collection(studentStore,"publicClasses",cls.id,"attendance"));
    const days=attendanceSnap.docs.map(d=>d.data()).sort((a,b)=>String(b.date).localeCompare(String(a.date)));
    return {...cls,studentCount:cls.studentCount||0,sessions:days.length,days};
  }));
  const [ownSnap,notificationSnap,leaveSnap]=await Promise.all([
    getDocs(collection(studentStore,"studentAccounts",user.uid,"attendance")),
    getDocs(collection(studentStore,"studentAccounts",user.uid,"notifications")),
    getDocs(query(collection(studentStore,"publicClasses",mapping.classId,"leaveApplications"),where("studentUid","==",user.uid)))
  ]);
  const attendance={}; attendance[mapping.classId]={};
  ownSnap.forEach(d=>{const v=d.data();if(v.date)attendance[mapping.classId][v.date]={[String(mapping.roll)]:v.status};});
  const notifications=notificationSnap.docs.map(d=>({id:d.id,...d.data()}));
  const leaveApplications=leaveSnap.docs.map(d=>({id:d.id,...d.data()}));
  return {classes,students:[],attendance,classDetails,leaveApplications,notifications};
}
export async function updateLeave(classId,leaveId,status){
  const {updateDoc}=await import("https://www.gstatic.com/firebasejs/10.14.1/firebase-firestore.js");
  await updateDoc(doc(store,"publicClasses",String(classId),"leaveApplications",String(leaveId)),{status,reviewedAt:new Date().toISOString()});
}
export async function submitStudentLeave(mapping,leave){
  if(!studentAuth.currentUser) throw new Error("Your student session has expired. Please log in again.");
  if(!mapping?.classId || !mapping?.studentId) throw new Error("Student profile is incomplete. Please log in again.");
  if(!leave?.from || !leave?.to || leave.to<leave.from || !String(leave.reason||"").trim()) throw new Error("Enter valid leave dates and a reason.");
  const id=crypto.randomUUID();
  await setDoc(doc(studentStore,"publicClasses",mapping.classId,"leaveApplications",id),{
    ...plain(leave),studentUid:studentAuth.currentUser.uid,studentId:mapping.studentId,
    classId:mapping.classId,status:"Pending",submittedAt:serverTimestamp()
  });
  return id;
}

export function onStudentAuthStateChanged(callback){
  return onAuthStateChanged(studentAuth,callback);
}
export async function restoreStudentSession(user){
  if(!user) return null;
  const snap=await getDoc(doc(studentStore,"studentAccounts",user.uid));
  if(!snap.exists()) return null;
  const mapping=snap.data();
  if(mapping.studentUid && mapping.studentUid!==user.uid) throw new Error("Student account mapping does not match this login.");
  if(!mapping.classId || !mapping.studentId || mapping.roll==null) throw new Error("Student profile is incomplete. Ask your teacher to update the account.");
  return {user,mapping};
}
export function watchStudentUpdates(mapping, callbacks={}){
  const uid=studentAuth.currentUser?.uid;
  if(!uid) throw new Error("Student session is not active.");
  const unsubs=[];
  const accountRef=doc(studentStore,"studentAccounts",uid);
  unsubs.push(onSnapshot(accountRef,snap=>{
    if(snap.exists()) callbacks.onProfile?.(snap.data());
  },err=>callbacks.onError?.(err)));
  const classesQuery=query(collection(studentStore,"publicClasses"),where("active","==",true));
  unsubs.push(onSnapshot(classesQuery,async snap=>{
    try{
      const classes=snap.docs.map(d=>({id:d.id,...d.data()}));
      const classDetails=await Promise.all(classes.map(async cls=>{
        const daysSnap=await getDocs(collection(studentStore,"publicClasses",cls.id,"attendance"));
        const days=daysSnap.docs.map(d=>d.data()).sort((a,b)=>String(b.date).localeCompare(String(a.date)));
        return {...cls,studentCount:cls.studentCount||0,sessions:days.length,days};
      }));
      callbacks.onClasses?.({classes,classDetails});
    }catch(error){callbacks.onError?.(error)}
  },err=>callbacks.onError?.(err)));
  const attendanceRef=collection(studentStore,"studentAccounts",uid,"attendance");
  unsubs.push(onSnapshot(attendanceRef,snap=>{
    const attendance={[mapping.classId]:{}};
    snap.forEach(d=>{const v=d.data();attendance[mapping.classId][v.date]={[String(mapping.roll)]:v.status};});
    callbacks.onAttendance?.(attendance);
  },err=>callbacks.onError?.(err)));
  const notificationRef=collection(studentStore,"studentAccounts",uid,"notifications");
  unsubs.push(onSnapshot(notificationRef,snap=>{
    callbacks.onNotifications?.(snap.docs.map(d=>({id:d.id,...d.data()})));
  },err=>callbacks.onError?.(err)));
  const leaveRef=query(collection(studentStore,"publicClasses",String(mapping.classId),"leaveApplications"),where("studentUid","==",uid));
  unsubs.push(onSnapshot(leaveRef,snap=>{
    callbacks.onLeaveApplications?.(snap.docs.map(d=>({id:d.id,...d.data()})));
  },err=>callbacks.onError?.(err)));
  return ()=>unsubs.forEach(unsub=>unsub());
}


export async function listEnrollmentClasses(){
  const snap=await getDocs(query(collection(studentStore,"publicClasses"),where("active","==",true)));
  return snap.docs.map(d=>({id:d.id,...d.data()}));
}
export async function createEnrollmentRequest({classId,className,teacherUid,name,roll,email,password,photoFile}){
  if(!classId||!className||!teacherUid||!name?.trim()||!roll?.trim()||!email?.trim()||!password||!photoFile) throw new Error("Complete every field and select a reference photograph.");
  if(!/^image\/(jpeg|png|webp)$/i.test(photoFile.type)) throw new Error("Use a JPG, PNG or WEBP photograph.");
  if(photoFile.size>5*1024*1024) throw new Error("The photograph must be 5 MB or smaller.");
  const alias=await studentAlias(className,roll);
  const cred=await createUserWithEmailAndPassword(studentAuth,alias,password);
  const requestId=crypto.randomUUID();
  const path="enrollmentPhotos/"+cred.user.uid+"/"+requestId;
  try{
    await uploadBytes(storageRef(studentStorage,path),photoFile,{contentType:photoFile.type});
    await setDoc(doc(studentStore,"enrollmentRequests",requestId),{
      requestId,studentUid:cred.user.uid,classId:String(classId),className:String(className),
      teacherUid:String(teacherUid),name:String(name).trim(),roll:String(roll).trim(),
      contactEmail:String(email).trim().toLowerCase(),photoPath:path,status:"pending",
      requestedAt:serverTimestamp()
    });
    return {requestId,uid:cred.user.uid};
  }catch(error){
    await deleteObject(storageRef(studentStorage,path)).catch(()=>{});
    await deleteUser(cred.user).catch(()=>{});
    throw error;
  }
}
export async function listTeacherEnrollmentRequests(teacherUid){
  await requireTeacherSession(teacherUid);
  const snap=await getDocs(query(collection(studentStore,"enrollmentRequests"),where("teacherUid","==",teacherUid)));
  return snap.docs.map(d=>({id:d.id,...d.data()})).sort((a,b)=>(b.requestedAt?.toMillis?.()||0)-(a.requestedAt?.toMillis?.()||0));
}
export async function watchTeacherEnrollmentRequests(teacherUid,callback,onError=()=>{}){
  await requireTeacherSession(teacherUid);
  return onSnapshot(query(collection(studentStore,"enrollmentRequests"),where("teacherUid","==",teacherUid)),snap=>{
    callback(snap.docs.map(d=>({id:d.id,...d.data()})).sort((a,b)=>(b.requestedAt?.toMillis?.()||0)-(a.requestedAt?.toMillis?.()||0)));
  },onError);
}
export async function getEnrollmentPhoto(photoPath){
  if(!auth.currentUser) throw new Error("Teacher session is not active.");
  return getBlob(storageRef(storage,photoPath));
}
export async function reviewEnrollmentRequest({teacherUid,requestId,status,student}){
  await requireTeacherSession(teacherUid);
  if(!["approved","rejected"].includes(status)) throw new Error("Invalid enrollment decision.");
  const requestRef=doc(store,"enrollmentRequests",requestId),snap=await getDoc(requestRef);
  if(!snap.exists()) throw new Error("Enrollment request no longer exists.");
  const request=snap.data();
  if(request.teacherUid!==teacherUid) throw new Error("You do not own this enrollment request.");
  if(request.status!=="pending") throw new Error("This enrollment request has already been reviewed.");
  const batch=writeBatch(store),notificationId=crypto.randomUUID();
  const accountRef=doc(store,"studentAccounts",request.studentUid);
  if(status==="approved"){
    if(!student?.id||!Array.isArray(student.descriptors)||!student.descriptors.length) throw new Error("A valid face reference must be processed before approval.");
    if(String(student.classId)!==String(request.classId)||String(student.roll)!==String(request.roll)||String(student.authUid)!==String(request.studentUid)) throw new Error("Student details do not match the request.");
    const profileRef=doc(store,"teacherData",teacherUid,"students",String(student.id));
    const classRef=doc(store,"publicClasses",request.classId);
    const classSnap=await getDoc(classRef);
    if(!classSnap.exists()||classSnap.data().teacherUid!==teacherUid||classSnap.data().active!==true) throw new Error("The class is no longer active or is not owned by this teacher.");
    const existing=await getDocs(collection(store,"teacherData",teacherUid,"students"));
    if(existing.docs.some(d=>String(d.data().classId)===String(request.classId)&&norm(d.data().roll)===norm(request.roll))) throw new Error("This roll number is already registered in this class.");
    batch.set(profileRef,{...plain(student),descriptors:Object.fromEntries(student.descriptors.map((sample,index)=>[String(index),sample])),authUid:request.studentUid});
    batch.set(classRef,{studentCount:(Number(classSnap.data().studentCount)||0)+1,updatedAt:serverTimestamp()},{merge:true});
  }
  batch.set(accountRef,{
    studentUid:request.studentUid,teacherUid,classId:String(request.classId),
    ...(status==="approved"?{studentId:String(student.id)}:{}),
    className:String(request.className),roll:String(request.roll),name:String(request.name),
    enrollmentStatus:status,updatedAt:serverTimestamp()
  });
  batch.update(requestRef,{status,reviewedAt:serverTimestamp(),reviewedBy:teacherUid});
  batch.set(doc(store,"studentAccounts",request.studentUid,"notifications",notificationId),{
    id:notificationId,message:status==="approved"?"Your enrollment in "+request.className+" has been approved. You can now sign in.":"Your enrollment request for "+request.className+" was not approved.",
    type:"enrollment",status,createdAt:serverTimestamp(),date:new Date().toISOString().slice(0,10)
  });
  await batch.commit();
  if(request.photoPath) await deleteObject(storageRef(storage,request.photoPath)).catch(()=>{});
  return true;
}
export async function enableStudentPush(){
  if(!studentAuth.currentUser) throw new Error("Sign in to your student account first.");
  if(!WEB_PUSH_VAPID_KEY || WEB_PUSH_VAPID_KEY.startsWith("PASTE_")) throw new Error("Firebase Web Push key has not been added yet. Generate a VAPID key in Firebase Console and add it to firebase-cloud.js.");
  if(!("serviceWorker" in navigator) || !("Notification" in window)) throw new Error("This browser does not support web push notifications.");
  // Load optional messaging only when a student explicitly enables notifications.
  const { getMessaging, getToken, isSupported } = await import("https://www.gstatic.com/firebasejs/10.14.1/firebase-messaging.js");
  if(!(await isSupported())) throw new Error("Firebase messaging is not supported in this browser.");
  const permission=await Notification.requestPermission();
  if(permission!=="granted") throw new Error("Notification permission was not granted. Allow notifications for this site in Chrome settings.");
  const registration=await navigator.serviceWorker.register("./firebase-messaging-sw.js");
  const messaging=getMessaging(studentApp);
  const token=await getToken(messaging,{vapidKey:WEB_PUSH_VAPID_KEY,serviceWorkerRegistration:registration});
  if(!token) throw new Error("Could not obtain a push token. Try again after allowing notifications.");
  await setDoc(doc(studentStore,"studentAccounts",studentAuth.currentUser.uid,"pushTokens",token),{token,createdAt:serverTimestamp(),updatedAt:serverTimestamp()},{merge:true});
  return true;
}
export async function logoutStudent(){await signOut(studentAuth);}
export function currentUser(){return auth.currentUser;}
window.msuFirebase={registerTeacher,loginTeacher,logout,loadTeacher,saveTeacher,createStudentAccount,loginStudent,logoutStudent,loadStudentData,submitStudentLeave,updateLeave,loadTeacherLeaveApplications,watchTeacherLeaveApplications,currentUser,listEnrollmentClasses,createEnrollmentRequest,listTeacherEnrollmentRequests,watchTeacherEnrollmentRequests,getEnrollmentPhoto,reviewEnrollmentRequest};
window.msuFirebaseReady=true;
