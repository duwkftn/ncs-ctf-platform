package kr.example.member;

import java.sql.*;
import javax.servlet.http.*;

public class LoginServlet extends HttpServlet {
    private Connection conn;

    protected void doPost(HttpServletRequest req, HttpServletResponse res) throws java.io.IOException {
        String id = req.getParameter("id");
        String pw = req.getParameter("pw");
        if (id == null || pw == null) { res.sendError(400); return; }
        try {
            String hashed = PasswordUtil.sha256WithSalt(pw, id);
            Statement st = conn.createStatement();
            ResultSet rs = st.executeQuery(
                "SELECT no, name FROM member WHERE id = '" + id + "' AND pw_hash = '" + hashed + "'");
            if (rs.next()) {
                HttpSession s = req.getSession(true);
                s.setAttribute("memberNo", rs.getInt("no"));
                res.sendRedirect("/main");
            } else {
                res.sendRedirect("/login?fail=1");
            }
        } catch (SQLException e) {
            res.sendError(500);
        }
    }
}
