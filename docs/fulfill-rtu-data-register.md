
# Models without (or with too few) RTU data registers

Page: `/rtu-data-registers` (built from `modbus_registers`). Goal: every model has ONE source PDF that contains everything, including the Modbus / RTU register table. Process: project skill `fulfill-rtu-data-register` (`.claude/skills/fulfill-rtu-data-register/SKILL.md`), one model at a time, shipped to production as a migration (the user uploads the new PDF to the same folder path before deploy).

Columns:
- Registers = rows in `modbus_registers` today (local DB, 2026-12-12). Parameters = rows in `parameters`.
- Why empty = reason from the imported manual (`data/curated/*.json` notes, `client/src/lib/registerGaps.ts`).
- Found Complete PDF = URL (and edition / host type) of ONE PDF that has the register table AND all the content of the current manual. `-` = not searched yet, `Not found` = searched, nothing suitable.
- Downloaded = Yes (pages, checked: register table pages) / No.
- Is replace? = Yes when the new PDF replaces the current one (single PDF per model); No / Pending otherwise.
- Is-Done? = Yes only after registers are imported, verified and the migration is in the repo.

## A. Empty register list (9 models)

| # | Brand | Model | Params | Registers | Current PDF (local) | Why empty | Found Complete PDF | Downloaded | Is replace? | Is-Done? |
|---|---|---|---|---|---|---|---|---|---|---|
| 1 | OMRON | V1000 (CIMR-VZA) | 577 | 76 | `vfd-manuals/OMRON/v1000_user-manual_741325.pdf` (SIEC71060620-01-OY, 411 pages; replaced TOEP C71060622-01-OY, 454 pages, which had no C.10) | Replaced: new edition has C.10 MEMOBUS/Modbus Data Table (PDF pp. 368–375) + C.11 Enter Command | Local copy `C:/Users/mamun/Downloads/v1000_user-manual_741325.pdf` (source URL not recorded; ManualsHive / ManualsLib mirror) | Yes | Yes | Yes (local 2026-12-13; production: upload the PDF, deploy — data task `replace-manual:omron-v1000-cimr-vza.json`) |
| 2 | Mitsubishi Electric | FR-E800 | 703 | 138 | `vfd-manuals/Mitsubishi Electric/Mitsubishi Electric FR-E800 Instruction Manual (Function and Communication) IB-0600868ENG-s and IB-0600871ENG-s.pdf` (1030 pages = Function manual IB(NA)-0600868ENG-S pp. 1-688 + Communication manual IB(NA)-0600871ENG-S pp. 689-1030, joined locally; replaced the Function-only PDF, 688 pages) | Replaced: Mitsubishi publishes the MODBUS RTU registers only in the separate Communication manual; per the user's single-PDF rule the two official manuals were joined into one PDF. Registers: Communication manual printed pp. 265-268 (71) + monitor codes 402xx from the Function manual printed pp. 395-398 (67) | Communication manual: https://dl.mitsubishielectric.com/dl/fa/document/manual/inv/ib0600871eng/ib0600871engs.pdf (OFFICIAL, edition S 2605, 342 pages); Function: https://dl.mitsubishielectric.com/dl/fa/document/manual/inv/ib0600868eng/ib0600868engs.pdf | Yes | Yes | Yes (local 2026-12-13; production: upload the joined PDF, deploy - data task `replace-manual:mitsubishi-electric-fr-e800.json`) |
| 3 | Vacon (Danfoss) | Vacon 100 INDUSTRIAL | 905 | 53 | `vfd-manuals/Vacon (Danfoss)/Vacon (Danfoss) Vacon 100 INDUSTRIAL Application Guide AB275637269262en-000801 and Modbus User Manual BC361182856709en-000401.pdf` (384 pages = Application Guide pp. 1-328 + Modbus manual DPD00156D pp. 329-384, joined locally; replaced the Application-Guide-only PDF, 328 pages) | Replaced: the Application Guide has no register map; Danfoss publishes it in the separate Modbus TCP/UDP and Modbus RTU User Manual, so the two official manuals were joined into one PDF. Registers: Modbus manual printed pp. 30-44 (Table 19 holding-register map, process data, ID map, counters, fault history, timeout). Coils / discrete inputs are TCP/UDP only (Table 15), not listed as RTU registers | Modbus manual: https://assets.danfoss.com/documents/270144/BC361182856709en-000401.pdf (OFFICIAL, DPD00156D, 56 pages); Application Guide: https://assets.danfoss.com/documents/274569/AB275637269262en-000801.pdf | Yes | Yes | Yes (local 2026-12-13; production: upload the joined PDF, deploy - data task `replace-manual:vacon-danfoss-vacon-100-industrial.json`) |
| 4 | Schneider Electric | Altivar 312 | 200 | 0 | `vfd-manuals/Altivar/VFD_ATV312_programming_manual.pdf` (126 pages) | Programming manual has no Modbus register map; separate Modbus / CANopen manuals | - | No | Pending | No |
| 5 | Fuji Electric | FRENIC-Multi | 276 | 0 | `vfd-manuals/Fuji/FRENIC-Multi-instruction-manual.pdf` (224 pages) | No register map; refers to the separate "RS-485 Communication User's Manual" (MEH448b) | - | No | Pending | No |
| 6 | Fuji Electric | FRENIC-Mini (C2) | 222 | 0 | `vfd-manuals/FRENIC/FRENIC-Mini-C2-instruction-manual.pdf` (218 pages) | No register map; only y-code RS-485 settings; separate "RS-485 Communication User's Manual" | - | No | Pending | No |
| 7 | Danfoss | VLT Micro Drive FC 51 | 237 | 0 | `vfd-manuals/Danfoss/Danfoss VLT Micro Drive FC 51 Programming Guide.pdf` (74 pages) | Programming guide has no Modbus register table (protocol selection and group 8 only) | - | No | Pending | No |
| 8 | Emerson (Control Techniques) | Unidrive SPM | 1109 | 0 | `vfd-manuals/Emerson (Control Techniques)/Emerson (Control Techniques) Unidrive SPM User Guide.pdf` (304 pages) | User guide has no Modbus register map (serial parameters, RJ45 pinout, fieldbus modules only) | - | No | Pending | No |
| 9 | Control Techniques (Nidec) | Unidrive M200/M201 | 831 | 0 | `vfd-manuals/Control Techniques (Nidec)/Control Techniques (Nidec) Unidrive M200_M201 User Guide.pdf` (204 pages) | User guide has no Modbus register map (connections and Menu 11 only). Also: the model is not mapped to common functions (open item) | - | No | Pending | No |

## B. Very few registers, check first whether the table is complete (4 models)

Not known to be incomplete. Compare the imported rows with the register table in the current PDF; if the table is complete in the PDF, mark `Is-Done?` = Yes (nothing to do), otherwise handle like section A.

| # | Brand | Model | Params | Registers | Current PDF (local) | Check | Found Complete PDF | Downloaded | Is replace? | Is-Done? |
|---|---|---|---|---|---|---|---|---|---|---|
| 10 | Hyundai | N700E | 167 | 2 | `vfd-manuals/Hyundai/Hyundai N700E N700E Instruction Manual v07.pdf` (135 pages) | 2 rows only; is there a register table in the PDF? | - | No | Pending | No |
| 11 | ABB | ACS355 | 518 | 10 | `vfd-manuals/ABB/ABB ACS355 User_s Manual 3AUA0000066143 Rev E.pdf` (440 pages) | 10 rows; fieldbus / Modbus chapter and "Actual signals" mapping may hold more | - | No | Pending | No |
| 12 | Veichi | AC300 | 495 | 14 | `vfd-manuals/Veichi/Veichi AC300 AC300 Manual v1.3.1.pdf` (196 pages) | 14 rows; communication chapter may hold more | - | No | Pending | No |
| 13 | Delta | VFD-EL | 243 | 16 | `vfd-manuals/Delta/Delta-VFD-EL-Series-Users-Manual.pdf` (181 pages) | 16 rows; communication chapter (command / status registers) may hold more | - | No | Pending | No |

Rules for every row: one PDF per model after the work; new PDF at the same folder path on the server; the change ships as a migration; no register is ever invented or taken from another manual.
