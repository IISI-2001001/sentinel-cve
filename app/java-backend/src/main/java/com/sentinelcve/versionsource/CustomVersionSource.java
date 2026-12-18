package com.sentinelcve.versionsource;

/** 特例產品的專屬版本來源程式。以 Spring @Component 註冊後，會自動出現在「版本來源設定 > 專屬程式」下拉選單；
 * 程式自行負責來源網址、解析、LTS 判斷與防誤判，不需要任何參數。 */
public interface CustomVersionSource extends VersionSource {
}
