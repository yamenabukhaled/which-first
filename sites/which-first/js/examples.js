// The validator's examples. They are made up, and have nothing to do with the planner's three
// offices, so it is clear that the page works for anyone's files.
import { BROKEN_EXAMPLE } from "./validator-text.js";

const HOUSING = {
  requires_version: 1,
  organization: { id: "university_housing", name: "University Housing" },
  documents: {
    photo_id: "Photo ID",
    admission_letter: "Admission letter",
    bank_account_letter: "Bank account letter",
    housing_contract: "Housing contract",
  },
  services: [{
    id: "get_room",
    name: "Get a room",
    needs: [{ document: "photo_id" }, { document: "admission_letter" }, { document: "bank_account_letter" }],
    issues: ["housing_contract"],
  }],
};
const BANK = {
  requires_version: 1,
  organization: { id: "campus_bank", name: "Campus Bank" },
  documents: {
    photo_id: "Photo ID",
    student_id_card: "Student ID card",
    bank_account_letter: "Bank account letter",
  },
  services: [{
    id: "open_student_account",
    name: "Open a student account",
    needs: [{ document: "photo_id" }, { document: "student_id_card" }],
    issues: ["bank_account_letter"],
  }],
};
/** The ID office, with its own words for the contract from University Housing. */
const idOffice = (contract, contractName) => ({
  requires_version: 1,
  organization: { id: "id_office", name: "ID Office" },
  documents: {
    photo_id: "Photo ID",
    [contract]: contractName,
    student_id_card: "Student ID card",
  },
  services: [{
    id: "get_student_id",
    name: "Get a student ID card",
    needs: [{ document: "photo_id" }, { document: contract }],
    issues: ["student_id_card"],
  }],
});
const texts = (...files) => files.map((file) => JSON.stringify(file, null, 2));

/** Each example as a list of texts, one for each office. */
export const EXAMPLES = {
  loop: texts(HOUSING, BANK, idOffice("housing_contract", "Housing contract")),
  names: texts(HOUSING, BANK, idOffice("room_contract", "Room contract")),
  broken: [BROKEN_EXAMPLE],
};
