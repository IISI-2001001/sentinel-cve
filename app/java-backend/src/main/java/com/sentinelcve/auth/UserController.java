package com.sentinelcve.auth;

import com.sentinelcve.model.Project;
import com.sentinelcve.service.LogService;
import com.sentinelcve.state.AppState;
import org.springframework.dao.DuplicateKeyException;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.regex.Pattern;

/** User & login-account administration (SUPERADMIN only, enforced in SecurityConfig). Roles are assigned here. */
@RestController
@RequestMapping("/api/users")
public class UserController {

    private static final Pattern USERNAME = Pattern.compile("^[A-Za-z0-9._+-]{3,64}$");

    private final UserRepository users;
    private final RoleRepository roles;
    private final AuthService authService;
    private final LogService logService;
    private final AppState state;

    public UserController(UserRepository users, RoleRepository roles, AuthService authService, LogService logService, AppState state) {
        this.users = users;
        this.roles = roles;
        this.authService = authService;
        this.logService = logService;
        this.state = state;
    }

    @GetMapping
    public ResponseEntity<?> list() {
        return ResponseEntity.ok(users.list().stream().map(UserController::adminDto).toList());
    }

    @PostMapping
    public ResponseEntity<?> create(@RequestBody(required = false) Map<String, Object> body) {
        Map<String, Object> b = body != null ? body : Map.of();
        String name = trim(b.get("name"));
        String email = trim(b.get("email"));
        String department = trim(b.get("department"));
        boolean loginEnabled = Boolean.TRUE.equals(b.get("loginEnabled"));
        String username = resolveUsername(trim(b.get("username")), email, loginEnabled);
        String password = b.get("password") == null ? null : String.valueOf(b.get("password"));
        if (name == null) return bad("姓名為必填。");
        String role = b.containsKey("role") ? trim(b.get("role")) : AppUser.USER;
        String roleProblem = validateRole(role);
        if (roleProblem != null) return bad(roleProblem);
        String problem = validateAccount(username, loginEnabled, password, null, true);
        if (problem != null) return bad(problem);

        String hash = password != null && !password.isEmpty() ? authService.hash(password) : null;
        try {
            users.insert("pm-" + System.currentTimeMillis(), name, username, email, department, role,
                loginEnabled && hash != null, hash);
        } catch (DuplicateKeyException e) {
            return ResponseEntity.status(HttpStatus.CONFLICT).body(Map.of("error", "姓名或帳號已存在。"));
        }
        audit("新增使用者: " + name + (username != null ? " (" + username + ")" : ""));
        return ResponseEntity.ok(users.list().stream().filter(u -> u.name().equals(name)).findFirst()
            .map(UserController::adminDto).orElse(null));
    }

    @PutMapping("/{id}")
    public ResponseEntity<?> update(@PathVariable String id, @RequestBody(required = false) Map<String, Object> body) {
        Optional<AppUser> found = users.findById(id);
        if (found.isEmpty()) return ResponseEntity.status(HttpStatus.NOT_FOUND).body(Map.of("error", "找不到使用者。"));
        AppUser existing = found.get();
        Map<String, Object> b = body != null ? body : Map.of();

        String email = b.containsKey("email") ? trim(b.get("email")) : existing.email();
        String department = b.containsKey("department") ? trim(b.get("department")) : existing.department();
        String name = existing.name();
        String username = existing.username();
        boolean loginEnabled = existing.loginEnabled();

        String role = existing.role();
        if (!existing.isCveadmin()) {
            if (b.containsKey("role")) {
                role = trim(b.get("role"));
                String roleProblem = validateRole(role);
                if (roleProblem != null) return bad(roleProblem);
                AppUser self = AuthController.current();
                if (self != null && self.id().equals(id) && !java.util.Objects.equals(role, existing.role())) {
                    return bad("無法變更自己的角色。");
                }
            }
            if (b.containsKey("name")) name = trim(b.get("name"));
            if (name == null) return bad("姓名為必填。");
            if (b.containsKey("loginEnabled")) loginEnabled = Boolean.TRUE.equals(b.get("loginEnabled"));
            String explicit = b.containsKey("username") ? trim(b.get("username")) : existing.username();
            username = resolveUsername(explicit, email, loginEnabled);
            String problem = validateAccount(username, loginEnabled, existing.passwordHash() != null ? "x".repeat(authService.minPasswordLength()) : null, existing.id(), false);
            if (problem != null) return bad(problem);
        }
        try {
            users.updateProfile(id, name, username, email, department, loginEnabled);
            if (!java.util.Objects.equals(role, existing.role())) users.setRole(id, role);
        } catch (DuplicateKeyException e) {
            return ResponseEntity.status(HttpStatus.CONFLICT).body(Map.of("error", "姓名或帳號已存在。"));
        }
        if (!java.util.Objects.equals(role, existing.role())) audit("變更使用者角色: " + existing.name() + " → " + role);
        audit("編輯使用者: " + existing.name() + (existing.loginEnabled() != loginEnabled ? (loginEnabled ? " (開通登入)" : " (停用登入)") : ""));
        return ResponseEntity.ok(users.findById(id).map(UserController::adminDto).orElse(null));
    }

    @PostMapping("/{id}/password")
    public ResponseEntity<?> setPassword(@PathVariable String id, @RequestBody(required = false) Map<String, Object> body) {
        Optional<AppUser> found = users.findById(id);
        if (found.isEmpty()) return ResponseEntity.status(HttpStatus.NOT_FOUND).body(Map.of("error", "找不到使用者。"));
        String password = body != null && body.get("password") != null ? String.valueOf(body.get("password")) : null;
        String problem = authService.validatePassword(password,
            found.get().username() != null ? found.get().username() : accountFromEmail(found.get().email()));
        if (problem != null) return bad(problem);
        users.setPassword(id, authService.hash(password));
        audit("管理員設定使用者密碼: " + found.get().name());
        return ResponseEntity.ok(Map.of("success", true));
    }

    @PostMapping("/{id}/unlock")
    public ResponseEntity<?> unlock(@PathVariable String id) {
        users.unlock(id);
        audit("解除帳號鎖定: " + users.findById(id).map(AppUser::name).orElse(id));
        return ResponseEntity.ok(Map.of("success", true));
    }

    @DeleteMapping("/{id}")
    public ResponseEntity<?> delete(@PathVariable String id, @RequestParam(defaultValue = "false") boolean force) {
        Optional<AppUser> found = users.findById(id);
        if (found.isEmpty()) return ResponseEntity.ok(Map.of("success", true));
        if (found.get().isCveadmin()) {
            return ResponseEntity.status(HttpStatus.FORBIDDEN).body(Map.of("error", "cveadmin 為最高權限帳號,不可刪除。"));
        }
        AppUser self = AuthController.current();
        if (self != null && self.id().equals(id)) return bad("無法刪除自己的帳號。");

        List<String> referencing;
        synchronized (state.lock) {
            referencing = state.projects.stream()
                .filter(p -> p.getNotifyEmailRecipientIds() != null && p.getNotifyEmailRecipientIds().contains(id))
                .map(Project::getName).toList();
        }
        if (!referencing.isEmpty() && !force) {
            LinkedHashMap<String, Object> out = new LinkedHashMap<>();
            out.put("error", "此使用者仍被專案設為通知收件人: " + String.join("、", referencing));
            out.put("referencedBy", referencing);
            return ResponseEntity.status(HttpStatus.CONFLICT).body(out);
        }
        users.delete(id);
        audit("刪除使用者: " + found.get().name());
        return ResponseEntity.ok(Map.of("success", true));
    }

    private String validateRole(String role) {
        if (role == null) return "請選擇角色。";
        if (AppUser.SUPERADMIN.equals(role) || roles.find(role).isPresent()) return null;
        return "角色不存在。";
    }

    private String validateAccount(String username, boolean loginEnabled, String password, String selfId, boolean checkPolicy) {
        if (username != null) {
            if (!USERNAME.matcher(username).matches()) return "帳號僅可使用英數字、. _ + -,長度 3~64。";
            if (AppUser.CVEADMIN_USERNAME.equalsIgnoreCase(username)) return "此帳號名稱為系統保留。";
            Optional<AppUser> dup = users.findByUsername(username);
            if (dup.isPresent() && !dup.get().id().equals(selfId)) return "帳號「" + username + "」已被其他使用者使用。";
        }
        if (loginEnabled) {
            if (username == null) return "允許登入時必須設定帳號(未填時預設取 Email @ 前面的部分,請先填寫 Email 或帳號)。";
            if (password == null || password.isEmpty()) return "允許登入時必須設定密碼。";
        }
        if (checkPolicy && password != null && !password.isEmpty()) {
            String pw = authService.validatePassword(password, username);
            if (pw != null) return pw;
        }
        return null;
    }

    /** Explicit account if given; otherwise (when login is enabled) default to the part of the Email before '@'. */
    static String resolveUsername(String explicit, String email, boolean loginEnabled) {
        if (explicit != null) return explicit;
        return loginEnabled ? accountFromEmail(email) : null;
    }
    static String accountFromEmail(String email) {
        if (email == null) return null;
        int at = email.indexOf('@');
        String local = (at >= 0 ? email.substring(0, at) : email).trim();
        return local.isEmpty() ? null : local;
    }

    private void audit(String message) {
        AppUser actor = AuthController.current();
        authService.audit("INFO", message + (actor != null ? " (操作者: " + actor.username() + ")" : ""));
    }

    private static ResponseEntity<?> bad(String message) {
        return ResponseEntity.badRequest().body(Map.of("error", message));
    }

    private static String trim(Object o) {
        if (o == null) return null;
        String s = String.valueOf(o).trim();
        return s.isEmpty() ? null : s;
    }

    private static Map<String, Object> adminDto(AppUser u) {
        LinkedHashMap<String, Object> m = new LinkedHashMap<>(AuthController.userDto(u));
        m.put("loginEnabled", u.loginEnabled());
        m.put("hasPassword", u.passwordHash() != null);
        m.put("locked", u.isLocked());
        m.put("protectedAccount", u.isCveadmin());
        m.put("createdAt", u.createdAt() != null ? u.createdAt().toString() : null);
        m.put("lastLoginAt", u.lastLoginAt() != null ? u.lastLoginAt().toString() : null);
        return m;
    }
}
