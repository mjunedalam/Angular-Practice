PROCEDURE get_prewap_data_prc(result_crs OUT result_crs_type) is
  /*****************************************************************************************
       Procedure    :  get_prewap_data_prc
       Purpose      : Returns prewap data
   
       Date        By               Reason
       11/11/26    Mazhar Siddiqui  Created
  *******************************************************************************************/
begin
  OPEN result_crs FOR
    select a.*
      from exad_rcd_prewap a
     order by 1;