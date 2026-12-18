package com.sentinelcve.auth;

import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Optional;

/** Role & permission administration (SUPERADMIN only, enforced in SecurityConfig). */
@RestController
@RequestMapping("/api/roles")
public class RoleController {

    private final RoleRepository roles;
    private final PermissionService permissions;
    private final AuthService authService;

    public RoleController(RoleRepository roles, PermissionService permissions, AuthService authService) {
        this.roles = roles;
        this.permissions = permissions;
        this.authService = authService;
    }

    @GetMapping
    public ResponseEntity<?> list() {
        List<Map<String, Object>> out = new ArrayList<>();
        out.add(dto(new RoleRepository.Role(AppUser.SUPERADMIN, "管理員", "內建，擁有全部權限，不可修改或刪除", fullAccess())));
        for (RoleRepository.Role r : roles.list()) out.add(dto(r));
        Map<String, Object> body = new LinkedHashMap<>();
        body.put("features", Permissions.FEATURES.stream().map(f -> {
            Map<String, Object> m = new LinkedHashMap<>();
            m.put("id", f.id());
            m.put("name", f.name());
            m.put("description", f.description());
            m.put("adminOnly", f.adminOnly());
            m.put("sensitive", f.sensitive());
            return m;
        }).toList());
        body.put("roles", out);
        return ResponseEntity.ok(body);
    }

    @PostMapping
    public ResponseEntity<?> create(@RequestBody(required = false) Map<String, Object> body) {
        Map<String, Object> b = body != null ? body : Map.of();
        String name = trim(b.get("name"));
        if (name == null) return bad("角色名稱為必填。");
        if (AppUser.SUPERADMIN.equalsIgnoreCase(name) || "管理員".equals(name) || roles.nameTaken(name, null)) {
            return ResponseEntity.status(HttpStatus.CONFLICT).body(Map.of("error", "角色名稱已存在。"));
        }
        RoleRepository.Role role = new RoleRepository.Role("role-" + System.currentTimeMillis(), name,
            trim(b.get("description")), sanitize(b.get("permissions")));
        roles.insert(role);
        permissions.invalidate();
        audit("新增角色: " + name);
        return ResponseEntity.ok(dto(role));
    }

    @PutMapping("/{id}")
    public ResponseEntity<?> update(@PathVariable String id, @RequestBody(required = false) Map<String, Object> body) {
        if (AppUser.SUPERADMIN.equals(id)) return forbidden("內建「管理員」角色不可修改。");
        Optional<RoleRepository.Role> found = roles.find(id);
        if (found.isEmpty()) return ResponseEntity.status(HttpStatus.NOT_FOUND).body(Map.of("error", "找不到角色。"));
        Map<String, Object> b = body != null ? body : Map.of();
        RoleRepository.Role old = found.get();
        String name = b.containsKey("name") ? trim(b.get("name")) : old.name();
        if (name == null) return bad("角色名稱為必填。");
        if ("管理員".equals(name) || roles.nameTaken(name, id)) {
            return ResponseEntity.status(HttpStatus.CONFLICT).body(Map.of("error", "角色名稱已存在。"));
        }
        RoleRepository.Role role = new RoleRepository.Role(id, name,
            b.containsKey("description") ? trim(b.get("description")) : old.description(),
            b.containsKey("permissions") ? sanitize(b.get("permissions")) : old.permissions());
        roles.update(role);
        permissions.invalidate();
        audit("修改角色: " + name);
        return ResponseEntity.ok(dto(role));
    }

    @DeleteMapping("/{id}")
    public ResponseEntity<?> delete(@PathVariable String id) {
        if (AppUser.SUPERADMIN.equals(id)) return forbidden("內建「管理員」角色不可刪除。");
        Optional<RoleRepository.Role> found = roles.find(id);
        if (found.isEmpty()) return ResponseEntity.ok(Map.of("success", true));
        List<String> members = roles.memberNames(id);
        if (!members.isEmpty()) {
            return ResponseEntity.status(HttpStatus.CONFLICT).body(Map.of("error",
                "此角色仍有 " + members.size() + " 位使用者（" + String.join("、", members) + "），請先改派其他角色後再刪除。"));
        }
        roles.delete(id);
        permissions.invalidate();
        audit("刪除角色: " + found.get().name());
        return ResponseEntity.ok(Map.of("success", true));
    }

    /** Keeps only known features and valid levels; admin-only features can never be granted to a custom role. */
    static Map<String, String> sanitize(Object raw) {
        Map<?, ?> in = raw instanceof Map<?, ?> m ? m : Map.of();
        Map<String, String> out = new LinkedHashMap<>();
        for (Permissions.Feature f : Permissions.FEATURES) {
            Object v = in.get(f.id());
            String level = v == null ? Permissions.NONE : String.valueOf(v);
            if (f.adminOnly() || !Permissions.LEVELS.contains(level)) level = Permissions.NONE;
            out.put(f.id(), level);
        }
        return out;
    }

    private Map<String, Object> dto(RoleRepository.Role r) {
        List<String> members = AppUser.SUPERADMIN.equals(r.id()) ? roles.memberNames(AppUser.SUPERADMIN) : roles.memberNames(r.id());
        Map<String, Object> m = new LinkedHashMap<>();
        m.put("id", r.id());
        m.put("name", r.name());
        m.put("description", r.description() != null ? r.description() : "");
        m.put("builtin", r.builtin());
        m.put("permissions", r.builtin() ? fullAccess() : sanitize(r.permissions()));
        m.put("members", members);
        return m;
    }

    private static Map<String, String> fullAccess() {
        Map<String, String> m = new LinkedHashMap<>();
        for (Permissions.Feature f : Permissions.FEATURES) m.put(f.id(), Permissions.MANAGE);
        return m;
    }

    private void audit(String message) {
        AppUser actor = AuthController.current();
        authService.audit("INFO", message + (actor != null ? " (操作者: " + actor.username() + ")" : ""));
    }

    private static ResponseEntity<?> bad(String message) {
        return ResponseEntity.badRequest().body(Map.of("error", message));
    }

    private static ResponseEntity<?> forbidden(String message) {
        return ResponseEntity.status(HttpStatus.FORBIDDEN).body(Map.of("error", message));
    }

    private static String trim(Object o) {
        if (o == null) return null;
        String s = String.valueOf(o).trim();
        return s.isEmpty() ? null : s;
    }
}
