const {onDocumentCreated}=require("firebase-functions/v2/firestore");
const {initializeApp}=require("firebase-admin/app");
const {getFirestore}=require("firebase-admin/firestore");
const {getMessaging}=require("firebase-admin/messaging");
initializeApp();
exports.sendStudentNotification=onDocumentCreated("studentAccounts/{uid}/notifications/{notificationId}",async event=>{
  const data=event.data?.data()||{};
  const uid=event.params.uid;
  const db=getFirestore();
  const snap=await db.collection("studentAccounts").doc(uid).collection("pushTokens").get();
  if(snap.empty)return;
  const tokens=snap.docs.map(d=>d.id);
  const message={
    tokens,
    notification:{
      title:"MSU SmartClass Attendance",
      body:data.message||"You have a new attendance update."
    },
    webpush:{
      fcmOptions:{link:"https://deepak025y.github.io/smartclass-attendance-for-MSU/student.html"}
    }
  };
  const result=await getMessaging().sendEachForMulticast(message);
  const batch=db.batch();
  result.responses.forEach((response,index)=>{
    if(!response.success && ["messaging/registration-token-not-registered","messaging/invalid-registration-token"].includes(response.error?.code)){
      batch.delete(snap.docs[index].ref);
    }
  });
  await batch.commit();
});
