import fs from "fs";
import path from "path";

const filePath = path.resolve("backend/controllers/nomineeRecordController.js");
let code = fs.readFileSync(filePath, "utf8");

// Normalize line endings to LF for easier manipulation
code = code.replace(/\r\n/g, "\n");

// 1. Update listNominees to include userNominees
const oldNomineesQuery = `  try {
    nominees = await Nominee.find(filter).sort({ createdAt: -1 }).lean();
  } catch (err) {
    // MongoDB offline or disconnected
  }`;

const newNomineesQuery = `  try {
    nominees = await Nominee.find(filter).sort({ createdAt: -1 }).lean();
  } catch (err) {
    // MongoDB offline or disconnected
  }
  let userNominees = [];
  try {
    const userFilter = { role: "NOMINEE" };
    if (ownerId && ownerId !== "undefined") userFilter.ownerId = ownerId;
    if (email && email !== "undefined") userFilter.email = email.toLowerCase();
    userNominees = await User.find(userFilter).sort({ createdAt: -1 }).lean();
  } catch (err) {
    // MongoDB offline or disconnected
  }`;

if (code.includes(oldNomineesQuery)) {
  code = code.replace(oldNomineesQuery, newNomineesQuery);
}

const oldForEach = `  records.forEach(addNom);
  nominees.forEach(addNom);`;

const newForEach = `  records.forEach(addNom);
  nominees.forEach(addNom);
  userNominees.forEach(addNom);`;

if (code.includes(oldForEach)) {
  code = code.replace(oldForEach, newForEach);
}

// 2. In createNominee: sync to User collection
const oldCreateEnd = `  try {
    await Nominee.findOneAndUpdate(
      { email: payload.email },
      {
        ownerId: payload.ownerId,
        name: payload.name,
        email: payload.email,
        phone: payload.phone || "",
        relationship: payload.relationship || "Family",
        allocatedPercentage: payload.allocatedPercentage || 50,
      },
      { upsert: true, new: true }
    );
  } catch (err) {
    console.warn("Nominee model sync notice:", err.message);
  }`;

const newCreateEnd = `  try {
    await Nominee.findOneAndUpdate(
      { email: payload.email },
      {
        ownerId: payload.ownerId,
        name: payload.name,
        email: payload.email,
        phone: payload.phone || "",
        relationship: payload.relationship || "Family",
        allocatedPercentage: payload.allocatedPercentage || 50,
      },
      { upsert: true, new: true }
    );
  } catch (err) {
    console.warn("Nominee model sync notice:", err.message);
  }

  try {
    // Ensure nominee exists or is linked in User collection
    const existingUser = await User.findOne({ email: payload.email });
    if (!existingUser) {
      await User.create({
        fullName: payload.name || payload.fullName || "Nominee",
        email: payload.email,
        phone: payload.phone || "",
        role: "NOMINEE",
        ownerId: payload.ownerId,
        passwordHash: "$2a$10$Defau1tPasswordHashForNomineeInvitedByOwner000000000000",
      });
    } else if (existingUser.role === "NOMINEE" && (!existingUser.ownerId || existingUser.ownerId.toString() !== payload.ownerId.toString())) {
      existingUser.ownerId = payload.ownerId;
      await existingUser.save();
    }
  } catch (userErr) {
    console.warn("User sync notice for nominee:", userErr.message);
  }`;

if (code.includes(oldCreateEnd)) {
  code = code.replace(oldCreateEnd, newCreateEnd);
}

fs.writeFileSync(filePath, code, "utf8");
console.log("Successfully updated nomineeRecordController.js");
