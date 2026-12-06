-- WLDA letter Distribution list — EXAD.EXAD_DHUB_LKUP_DATA (APP_CODE = 'AGWA', LKUP_NAME = 'wlda_distribution_menu').
-- One row per recipient. Every WLDA letter prints the whole list, in this order.
-- Menu order in the app follows EP_CR_DATA_DT, so each value gets its own second offset.
-- Safe to re-run: a value that already exists is skipped.
-- Change 'SYSTEM' to your user id if audit columns should show who ran it.
-- Several names contain '&', so substitution variables are switched off for this script.

SET DEFINE OFF

INSERT INTO EXAD.EXAD_DHUB_LKUP_DATA
  (app_code, lkup_name, lkup_value, ep_cr_data_cd, ep_cr_data_dt, ep_lt_dmo_cd, ep_lt_data_mod_dt)
SELECT 'AGWA', s.lkup_name, s.lkup_value, 'SYSTEM',
       TRUNC(SYSDATE) + s.seq / 86400, 'SYSTEM', TRUNC(SYSDATE) + s.seq / 86400
FROM (
  SELECT 'wlda_distribution_menu' lkup_name, 'Director, South Ghawar Producing Dept., R-E3850, Udh' lkup_value, 1 seq FROM dual UNION ALL
  SELECT 'wlda_distribution_menu', 'Director, Central Ghawar Producing Dept., R S-103, Admin bldg, Mubaraz', 2 FROM dual UNION ALL
  SELECT 'wlda_distribution_menu', 'Director, Fixed Asset & Work-in-Progress, E-4300, DH', 3 FROM dual UNION ALL
  SELECT 'wlda_distribution_menu', 'Manager, APED, R-E3895, Abqaiq', 4 FROM dual UNION ALL
  SELECT 'wlda_distribution_menu', 'Manager, AOED, R-E3120, Abqaiq', 5 FROM dual UNION ALL
  SELECT 'wlda_distribution_menu', 'Manager, Southern Area Exploration Div., X-4410, DH', 6 FROM dual UNION ALL
  SELECT 'wlda_distribution_menu', 'Manager, AD & TS, X-6060, DH', 7 FROM dual UNION ALL
  SELECT 'wlda_distribution_menu', 'Administrator, Data Management Div., B-3105/R-60, LIP, DH', 8 FROM dual UNION ALL
  SELECT 'wlda_distribution_menu', 'Manager, Geophysical Technology Div., X-4030, DH', 9 FROM dual UNION ALL
  SELECT 'wlda_distribution_menu', 'Manager, Data Acquisition Div., R-3401N, DH', 10 FROM dual UNION ALL
  SELECT 'wlda_distribution_menu', 'Manager, Geospatial & Visual Solutions Div., X-1560, DH', 11 FROM dual UNION ALL
  SELECT 'wlda_distribution_menu', 'Manager, Land Affairs Div., R-158, DH', 12 FROM dual UNION ALL
  SELECT 'wlda_distribution_menu', 'Manager, Geomatics Svcs. Div, B-3116/R-4, LIP, DH', 13 FROM dual UNION ALL
  SELECT 'wlda_distribution_menu', 'Manager, Oil Facilities & Projects, X-6070, DH', 14 FROM dual UNION ALL
  SELECT 'wlda_distribution_menu', 'Manager, W/O Engg Divis., B-3193/R-209 A, DH', 15 FROM dual UNION ALL
  SELECT 'wlda_distribution_menu', 'Drilling Schedule Coordinator, B-3193/R-140, DH', 16 FROM dual UNION ALL
  SELECT 'wlda_distribution_menu', 'Manager, ARMD, X-7960, DH', 17 FROM dual UNION ALL
  SELECT 'wlda_distribution_menu', 'Manager, RDD, X-7570, DH', 18 FROM dual UNION ALL
  SELECT 'wlda_distribution_menu', 'Manager, RDPD, X-2080, DH', 19 FROM dual UNION ALL
  SELECT 'wlda_distribution_menu', 'Manager, ARMD, X-7850, DH', 20 FROM dual UNION ALL
  SELECT 'wlda_distribution_menu', 'Drilling Accounting Unit, E-4300, DH', 21 FROM dual UNION ALL
  SELECT 'wlda_distribution_menu', 'PE Well Files, R-3895, Abqaiq', 22 FROM dual UNION ALL
  SELECT 'wlda_distribution_menu', 'Manager, Wellsite Div., B. 1114, Abqaiq', 23 FROM dual UNION ALL
  SELECT 'wlda_distribution_menu', 'Coordinator, infrastructure Planning Div., E-4580, DH', 24 FROM dual
) s
WHERE NOT EXISTS (
  SELECT 1 FROM EXAD.EXAD_DHUB_LKUP_DATA t
  WHERE t.app_code = 'AGWA' AND t.lkup_name = s.lkup_name AND t.lkup_value = s.lkup_value
);

COMMIT;

-- Check (expect 24 rows, in this order):
-- SELECT lkup_value FROM EXAD.EXAD_DHUB_LKUP_DATA
--  WHERE app_code = 'AGWA' AND lkup_name = 'wlda_distribution_menu' ORDER BY ep_cr_data_dt;
