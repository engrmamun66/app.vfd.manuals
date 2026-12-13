
# Direct PDF links (checked with HTTP header only, nothing downloaded)

Imported? = the brand already has a manual in this app's manual set (Siemens, Delta, Fuji Electric, Omron, Schneider Electric, Yaskawa, LS Electric; the set also has Clvdrives, which is not in this list). Imported? is per brand, the model in the row can differ from the model already added.
Download? = Yes when the brand's PDF is already in the vfd-manuals folder, No otherwise (per brand, like Imported?).
Status: OK = HTTP 200 + application/pdf. OFFICIAL = manufacturer host. MIRROR = third-party host. 403 = server blocks bots, may work in a browser.

| # | Imported? | Download? | Brand | Model | Document | Direct PDF URL | Status |
|---|---|---|---|---|---|---|---|
| 1 | Yes | Yes | Siemens | SINAMICS V20 | Operating Instructions 01/2018, A5E34559884-009 | https://cache.industry.siemens.com/dl/files/193/109756193/att_942991/v1/V20_op_instr_0118_en-US.pdf | OK, OFFICIAL |
| 2 | Yes | Yes | Delta | MS300 | MS300 User Manual | https://vfds.com/manuals/delta/delta-ms300-manual.pdf | OK, MIRROR (no official PDF found) |
| 3 | Yes | Yes | ABB | ACS355 | User's Manual 3AUA0000066143 Rev E | https://library.e.abb.com/public/805f31a82d524d8aa8a750011e2cd001/EN_ACS355_UM_E_A5.pdf | OK, OFFICIAL |
| 4 | Yes | Yes | Mitsubishi Electric | FR-E800 | Instruction Manual (Connection) IB(NA)-0600865ENG-C (no full parameter list) | https://eu-assets.contentstack.com/v3/assets/blt5412ff9af9aef77f/blt45e2f3922a086c8e/6172b59eb04cff6af9e6a2aa/6442e518-18ed-11eb-901c-b8ca3a62a094_ib0600865engc.pdf | OK, OFFICIAL |
| 4b | Yes | Yes | Mitsubishi Electric | FR-E800 | Instruction Manual (Function) IB(NA)-0600868ENG, edition s (688 pages; full parameter list) joined with Instruction Manual (Communication) IB(NA)-0600871ENG, edition s (342 pages; MODBUS RTU registers) into ONE PDF of 1030 pages (single-PDF rule) | https://dl.mitsubishielectric.com/dl/fa/document/manual/inv/ib0600868eng/ib0600868engs.pdf + https://dl.mitsubishielectric.com/dl/fa/document/manual/inv/ib0600871eng/ib0600871engs.pdf | OK, OFFICIAL (joined locally) |
| 5 | Yes | Yes | Schneider Electric | ATV320 | Programming Manual NVE41295 v06 | https://download.schneider-electric.com/doc/NVE41295/ATV320_Programming_Manual_EN_NVE41295_06.pdf | OK, OFFICIAL (v06, 07/2025; v04 link is now 404) |
| 6 | Yes | Yes | Danfoss | VLT Micro Drive FC 51 | Programming Guide MG02C702 + Design Guide MG02K402 (joined into one PDF for the Modbus register tables) | https://assets.danfoss.com/documents/273489/AU361182403098en-000901.pdf ; Design Guide: https://files.danfoss.com/download/Drives/MG02K402.pdf | OK, OFFICIAL |
| 7 | Yes | Yes | INVT | Goodrive20 GD20 | GD20 VFD Manual V2.1 | https://www.invt.com/uploads/file1/20250902/GD20%20VFD%20Manual_V2.1.pdf | OK, OFFICIAL |
| 8 | Yes | Yes | Yaskawa | GA500 | Technical Manual SIEPC71061753B | https://eltron.pl/_upload/file/2FF/C24/BOM/2FFC24BOM.pdf | OK, MIRROR (yaskawa.com blocks curl) |
| 9 | Yes | Yes | Fuji Electric | FRENIC-Ace | User's Manual E3 24A7-E-0174a | https://www.fujielectric.fr/wp-content/uploads/2025/04/instruction-manual-product-motion-drives-user-manual-FRENIC-ACE-E3-24A7-E-0174a-en.pdf | OK, OFFICIAL |
| 9b | Yes | Yes | Fuji Electric | FRENIC (function codes) | Instruction Manual INR-SI47-1712c | https://americas.fujielectric.com/files/INR-SI47-1712c.pdf | OK, OFFICIAL |
| 10 | Yes | Yes | Omron | MX2 | MX2 User's Manual I570-E2 | https://files.omron.eu/downloads/latest/manual/en/i570_mx2_users_manual_en.pdf?v=1677332341 | OK, OFFICIAL |
| 10b | Yes | Yes | Omron | V1000 (CIMR-VZA) | V1000 Compact Vector Control Drive User's Manual SIEC71060620-01-OY (411 pages; local file `vfd-manuals/OMRON/v1000_user-manual_741325.pdf`; has the MEMOBUS/Modbus data table) | not recorded (ManualsHive / ManualsLib mirror) | OK, local copy |
| 11 | Yes | Yes | LS Electric | H100 | Operation / User Manual | https://www.wolfautomation.com/content/lsis-honehund-usermanual.pdf | OK, MIRROR |
| 12 | Yes | Yes | Hitachi | WJ200 | Instruction Manual NT325DX | https://www.hitachi-iesa.com/sites/default/files/inverter-pdf/WJ200%20Manual%20NT325DX.pdf | OK, OFFICIAL |
| 13 | Yes | Yes | Toshiba | VF-S15 | Instruction Manual E6581611 | https://www.toshiba.com/tic/datafiles/manuals/S15_Instruction_Manual.pdf | OK, OFFICIAL |
| 14 | Yes | Yes | Panasonic | VF200 (AVF200) | Instruction Manual WME-VF200-A 2013.01 | https://remontservodrive.ru/images/2023/remont-chastotnika-panasonic/vf200.pdf | OK, MIRROR (no official PDF found). Imported as ONE joined PDF (340 pages) = this manual (289 pages) + Communication Function Manual WMC-VF200COMC 2012.12 (Chinese, 51 pages, mirror http://www.gongboshi.com/file/upload/201612/14/10/10-52-48-57-22367.pdf; the official copy at device.panasonic.cn needs a registration) |
| 15 | Yes | Yes | WEG | CFW500 | Programming Manual (V2.0x) | https://cdn.automationdirect.com/static/manuals/wegdrives/cfw500_programming.pdf | OK, MIRROR. The cover of the file says V4.1X (document 10006739425/13, 08/2025). Imported as ONE joined PDF (317 pages) = this Programming Manual (287 pages) + CFW500 Modbus RTU User's Manual 10002253377/00 (06/2013, 30 pages, mirror http://www.wolfautomation.com/content/weg-cfw500-modbus-rtu-manual.pdf) |
| 16 | No | Yes | Lenze | i550 cabinet | Operating instructions 05/2024 | https://elmark-automation.com/amfile/file/download/file/138730/product/83244 | OK (served as octet-stream, starts with %PDF), MIRROR |
| 17 | No | Yes | Nidec | Unidrive M200/M300 | title not read, may be a brochure | https://acim.nidec.com/-/media/2c937f4dc84e4f5681937b187b2c7529.ashx | OK, OFFICIAL, content unconfirmed |
| 18 | No | Yes | Rockwell Automation | PowerFlex 520-series | User Manual 520-UM001 | https://www.skillscompetencescanada.com/wp-content/uploads/2021/08/SCNC22_19PS_520-um001_EN.pdf | OK, MIRROR |
| 19 | No | Yes | Allen-Bradley | PowerFlex 70 | User Manual 20A-UM001P-EN-P | https://my.goagilix.com/assets/b0/de/b0ded8cb-71a2-46f1-b044-bdc104f48786/20a-um001_-en-p.pdf | OK, MIRROR |
| 20 | Yes | Yes | Emerson (Control Techniques) | Unidrive SPM | User Guide (0471-0053-03) + Unidrive SP Advanced User Guide 0471-0002-11 (Modbus RTU chapter 7.2) | https://www.apator.com/sites/default/files/2025-12/unidrive-spm-user-guide.pdf ; https://icdn.tradew.com/file/201606/1569362/pdf/8135439.pdf | OK, MIRROR |
| 21 | Yes | Yes | Vacon (Danfoss) | Vacon 100 INDUSTRIAL | Application Guide AB275637269262en-000801 (328 pages) joined with VACON 100 Modbus TCP/UDP and Modbus RTU User Manual DPD00156D / BC361182856709en-000401 (56 pages; Modbus registers) into ONE PDF of 384 pages (single-PDF rule) | https://assets.danfoss.com/documents/274569/AB275637269262en-000801.pdf + https://assets.danfoss.com/documents/270144/BC361182856709en-000401.pdf | OK, OFFICIAL (joined locally) |
| 22 | No | Yes | Eaton | document MN040059 (DG1 not confirmed) | MN040059_EN | https://es-assets.eaton.com/DOCUMENTATION/AWB_MANUALS/MN040059_EN.pdf | OK, OFFICIAL, model unconfirmed |
| 23 | No | Yes | Bonfiglioli | Active Cube ACU401 | Quick Start Guide VEC515R6 (not full manual) | https://www.bonfiglioli.com/_default_upload_bucket/ACU401_QuickStartGuide_VEC515R6.pdf | OK, OFFICIAL |
| 24 | No | Yes | Shihlin Electric | SL3 | SL3 User Manual V1.03-05 (2025-01-24) | https://global.seec.com.tw/Templates/att/Shihlin%20SL3%20User%20Manual%20V1.03-05_20250124.pdf?lng=en | OK, OFFICIAL |
| 25 | Yes | Yes | Veichi | AC300 | AC300 Manual v1.3.1 | https://d.veichi.com/manual/ac300-manual-v1-3-1.pdf | OK, OFFICIAL |
| 26 | Yes | Yes | Inovance | MD200 | User Guide EN C02 19012113 | https://inovance.eu/fileadmin/downloads/Manuals/EN/MD200/MD200_User_Guide_EN_C02_19012113.PDF | OK, OFFICIAL |
| 26b | Yes | Yes | Inovance | MD520 | Function Guide EN A00 19011717 | https://inovance.eu/fileadmin/downloads/Manuals/EN/MD520/MD520_Function_Guide_EN_A00_19011717.pdf | OK, OFFICIAL |
| 27 | Yes | Yes | Hyundai | N700E | N700E Instruction Manual | https://www.driveswarehouse.com/documentation/Hyundai/N700EM.pdf | OK, MIRROR (hyundai-elec.com unreachable) |
| 27b | Yes | Yes | Hyundai | N700E | N700E Instruction Manual v07 | https://senergyelectric.com/wp-content/uploads/2022/02/3-n700e_v07_ang.pdf | OK, MIRROR |
| 28 | Yes | Yes | L&T | SX2000 | LT-SX2000 Manual (title unconfirmed) | https://click2electro.com/wp-content/uploads/2025/05/LT-SX2000-Manual.pdf | OK, MIRROR, content unconfirmed |
| 29 | Yes | Yes | Control Techniques (Nidec) | Unidrive M200/M201 | User Guide 0478-0042-04 (https://www.vfds.com/manuals/emerson/m200-series-manual.pdf, MIRROR) + Control User Guide 0478-0351-03 (https://cdn-static.nidec-netherlands.nl/media/3523-frequentieregelaars-unidrive-m200-m201-control-user-guide-en-iss3-0478-0351-03.pdf, OFFICIAL), joined into one PDF | OK |
| 29b | Yes | Yes | Control Techniques (Nidec) | Unidrive M200/M201 | Control Quick Start Guide 0478-0282-04 | https://acim.nidec.com/drives/control-techniques/-/media/controltechniques/files/step-by-step-guides/unidrive-m200-m201-control-quick-start-guide.ashx | OK, OFFICIAL |
| 30 | No | No | Fatek | - | Fatek appears to have no VFD product line (FvD on its site is HMI software) | not found | - |

Not found (1): Fatek. Fatek has no VFD product line (its site lists only PLC, HMI, SCADA, Servo, Remote I/O, IoT, OPC UA; "FvD" is HMI software).
Only a partial manual (quick start / connection guide, no full parameter list): Bonfiglioli. Mitsubishi Electric FR-E800: row 4 is the Connection manual (no parameter list); the parameters are in the Function manual, row 4b.
