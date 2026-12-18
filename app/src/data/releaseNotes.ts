export type ReleaseNoteType = '新增' | '調整' | '修正';

export interface ReleaseNote {
  version: string;
  date: string;
  items: { type: ReleaseNoteType; text: string }[];
}

// 每次升版（app/package.json）時，在陣列最前面新增一筆。
export const releaseNotes: ReleaseNote[] = [
  {
    version: '0.1.5',
    date: '2026-12-18',
    items: [
      { type: '修正', text: '被指派自訂角色的使用者，未出現在專案 Email 通知收件人與專案經理名單，且無法於「使用者管理」編輯/刪除' },
    ],
  },
  {
    version: '0.1.4',
    date: '2026-12-18',
    items: [
      { type: '新增', text: '系統管理權限控制：可自訂角色，每個系統管理功能可設為無／檢視／管理，並指派給使用者（新增「角色與權限」頁籤）' },
      { type: '新增', text: '專案「客戶與窗口資訊」支援多位窗口，每位窗口可填備註（舊資料自動轉為一位窗口）' },
      { type: '新增', text: '產品版本來源新增 Nagios XI、Vertica 專屬程式' },
      { type: '調整', text: '系統管理頁籤「組織與使用者管理」更名為「使用者管理」，並改善窄視窗的版面斷行' },
      { type: '調整', text: '專案詳情的六張 KPI 卡片僅顯示於「專案基本資訊」頁籤' },
    ],
  },
  {
    version: '0.1.3',
    date: '2026-12-18',
    items: [
      { type: '新增', text: '「產品版本」頁籤：所有人可查看各產品的新版本發布紀錄與受影響專案' },
      { type: '新增', text: '系統管理新增「產品版本監控」：全域排程、Teams/Email 彙整通知，通知全數失敗時保留 7 天並於下次檢查補發' },
      { type: '新增', text: '每個產品可設定版本來源（endoflife、GitHub、套件庫、RSS、JSON）或專屬程式（PostgreSQL、Kong），含來源測試與自動建議' },
      { type: '調整', text: '版本通知由各專案改為系統管理統一監控，專案頁移除版本通知設定' },
      { type: '調整', text: '系統說明、產品版本、專案管理頁面風格與系統管理一致' },
    ],
  },
  {
    version: '0.1.2',
    date: '2026-12-17',
    items: [
      { type: '新增', text: '專案批次新增產品改為「產品 × 部署環境」矩陣，可一次設定多個產品與多個環境' },
      { type: '調整', text: '批次新增的產品下拉選單預設為「請選擇產品」' },
    ],
  },
  {
    version: '0.1.1',
    date: '2026-12-17',
    items: [
      { type: '新增', text: '專案新增「客戶名稱」與「窗口資訊（姓名、Mail）」欄位' },
      { type: '修正', text: '新增產品後，專案內無法立即選到該產品' },
      { type: '修正', text: '同一產品套用到多個環境時，只會出現在其中一個環境' },
    ],
  },
  {
    version: '0.1.0',
    date: '2026-12-17',
    items: [
      { type: '新增', text: '登入功能（帳號密碼、Email 忘記密碼、cveadmin 與一般使用者角色）' },
      { type: '調整', text: '「組織與使用者管理」整合使用者清單與登入帳號；密碼規則為 8 字元以上且含大小寫與符號' },
      { type: '新增', text: '左上角顯示系統版號' },
    ],
  },
];
