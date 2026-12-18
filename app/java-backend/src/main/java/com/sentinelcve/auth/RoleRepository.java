package com.sentinelcve.auth;

import com.fasterxml.jackson.core.type.TypeReference;
import com.fasterxml.jackson.databind.ObjectMapper;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.core.RowMapper;
import org.springframework.stereotype.Repository;

import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Optional;

@Repository
public class RoleRepository {

    public record Role(String id, String name, String description, Map<String, String> permissions) {
        public boolean builtin() {
            return AppUser.SUPERADMIN.equals(id);
        }
    }

    private static final TypeReference<LinkedHashMap<String, String>> PERMS = new TypeReference<>() {};

    private final JdbcTemplate jdbc;
    private final ObjectMapper mapper;

    public RoleRepository(JdbcTemplate jdbc, ObjectMapper mapper) {
        this.jdbc = jdbc;
        this.mapper = mapper;
        this.rowMapper = this::mapRow;
    }

    private final RowMapper<Role> rowMapper;

    private Role mapRow(java.sql.ResultSet rs, int i) throws java.sql.SQLException {
        Map<String, String> perms;
        try {
            perms = mapper.readValue(rs.getString("permissions"), PERMS);
        } catch (Exception e) {
            perms = Map.of();
        }
        return new Role(rs.getString("id"), rs.getString("name"), rs.getString("description"), perms);
    }

    public List<Role> list() {
        return jdbc.query("SELECT id, name, description, permissions FROM roles ORDER BY created_at ASC, name ASC", rowMapper);
    }

    public Optional<Role> find(String id) {
        if (id == null) return Optional.empty();
        return jdbc.query("SELECT id, name, description, permissions FROM roles WHERE id = ?", rowMapper, id)
            .stream().findFirst();
    }

    public boolean nameTaken(String name, String exceptId) {
        Integer n = jdbc.queryForObject(
            "SELECT count(*) FROM roles WHERE lower(name) = lower(?) AND id <> ?", Integer.class, name, exceptId == null ? "" : exceptId);
        return n != null && n > 0;
    }

    public int count() {
        Integer n = jdbc.queryForObject("SELECT count(*) FROM roles", Integer.class);
        return n == null ? 0 : n;
    }

    public void insert(Role r) {
        jdbc.update("INSERT INTO roles (id, name, description, permissions) VALUES (?, ?, ?, ?::jsonb)",
            r.id(), r.name(), r.description(), json(r.permissions()));
    }

    public void update(Role r) {
        jdbc.update("UPDATE roles SET name = ?, description = ?, permissions = ?::jsonb WHERE id = ?",
            r.name(), r.description(), json(r.permissions()), r.id());
    }

    public void delete(String id) {
        jdbc.update("DELETE FROM roles WHERE id = ?", id);
    }

    public List<String> memberNames(String roleId) {
        return jdbc.queryForList("SELECT name FROM users WHERE role = ? ORDER BY name", String.class, roleId);
    }

    private String json(Map<String, String> perms) {
        try {
            return mapper.writeValueAsString(perms);
        } catch (Exception e) {
            throw new IllegalStateException(e);
        }
    }
}
