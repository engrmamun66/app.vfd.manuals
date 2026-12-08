/** Why a model has no rows in RTU - Data Registers. Each reason is taken from the curated extraction notes (data/curated/*.json),
 *  i.e. from what the imported manual itself says. Key = text contained in the model name (lower case). */
const GAPS: [string, string][] = [
  ['unidrive m200', 'The guide has no Modbus register map. It only states that the drive supports Modbus RTU (communication connections and Menu 11 serial parameters).'],
  ['micro drive fc 51', 'The manual has no Modbus register table; it only describes protocol selection and the bus parameters in group 8.'],
  ['unidrive spm', 'The guide has no Modbus register map. It only describes the serial communications parameters, the RJ45 connector pinout and the fieldbus Solutions Modules.'],
  ['frenic-mini', 'The instruction manual has no Modbus register map or communication data addresses. Only the y-code RS-485 settings are documented; communication details are in the separate "RS-485 Communication User\'s Manual".'],
  ['frenic-multi', 'The manual has no Modbus register map or communication data addresses. It refers to the separate "RS-485 Communication User\'s Manual" (MEH448b).'],
  ['fr-e800', 'This function manual has no Modbus register map. Communication is described in separate FR-E800 manuals.'],
  ['v1000 (cimr-vza)', 'The manual has no MEMOBUS/Modbus register data tables. Appendix C only documents the communication set-up; parameter MEMOBUS addresses are in the "Addr. Hex" column of the parameter table (Appendix B).'],
  ['altivar 312', 'The programming manual has no Modbus register/address map. It says communication details are in separate Modbus / CANopen manuals.'],
  ['vacon 100', 'The application guide has no Modbus register map. Parameters are listed with their Parameter ID; fieldbus protocol details are in the separate VACON 100 Modbus User Manual (not imported).'],
];

export function registerGapReason(modelName: string | undefined): string | null {
  if (!modelName) return null;
  const n = modelName.toLowerCase();
  return GAPS.find(([k]) => n.includes(k))?.[1] ?? null;
}
