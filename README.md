# Tea Time

八卦懶人包時間線。建立一個懶人包，先加人物與人物關係，再把事件依時間排上時間線；小道消息用紫色便利貼，留言板給編輯者討論。用私人連結分享，分「僅瀏覽」和「可編輯」兩條。

- 網頁：純 HTML／JavaScript，放在 GitHub Pages
- 資料與照片：Supabase（免費方案）

## 上線步驟

### 1. Supabase

1. 建一個新專案（地區選 Northeast Asia (Tokyo) 或 Southeast Asia (Singapore) 比較快）。
2. 左邊 **SQL Editor** → New query → 把 [`supabase/setup.sql`](supabase/setup.sql) 整段貼上 → **Run**，看到「Tea Time 設定完成 ✓」就好。
3. 左邊 **Authentication** → **Sign In / Providers** → 打開 **Allow anonymous sign-ins** → Save。
4. 到 **Project Settings → API Keys**（或首頁的 **Connect**）複製：
   - Project URL（像 `https://xxxx.supabase.co`）
   - Publishable key（`sb_publishable_…`），沒有的話用 `anon` `public` key
5. 把這兩個值填進 [`config.js`](config.js)。

> 這兩個值本來就設計成公開，放在網頁裡沒問題。不要把 `service_role` 或 `secret` key 放進來。

### 2. GitHub Pages

儲存庫 **Settings → Pages** → Source 選 **Deploy from a branch** → Branch 選 `main`、資料夾 `/ (root)` → Save。一兩分鐘後網址會出現在同一頁，像 `https://帳號.github.io/tea-time/`。

## 安全怎麼做

- 每個人第一次打開網站會自動拿到一個匿名身分（存在瀏覽器裡），不用註冊。
- 只有用私人連結加入過的人，資料庫才讓他讀到那個懶人包；可編輯的人才能新增、修改。這些規則寫在資料庫裡（Row Level Security），不是靠網頁擋。
- 換新連結後舊連結立刻失效。作者可以在「參與者」把人移除。
- 換裝置時，到「設定 → 在其他裝置使用」拿自己的專屬連結。

## 注意

- Supabase 免費專案連續一週沒人用會暫停，登入後台按 Restore 就會恢復，資料不會不見。
- 重跑 `setup.sql` 會**清空所有資料**，只在第一次設定時用。

## 本機測試

`test/` 裡有權限規則的 SQL 測試（`stub.sql` 模擬 Supabase 環境、`scenario.sql` 跑各種權限情境），和不連 Supabase 的模擬資料層 `mock-api.js`。
