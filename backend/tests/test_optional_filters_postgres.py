"""Execute route SQL with omitted filters on temporary local PostgreSQL tables."""
import ast
import os
from pathlib import Path
import re
import unittest
from uuid import uuid4

from sqlalchemy import create_engine, text
from sqlalchemy.engine import make_url

URL = os.getenv('HEADMASTER_FILTER_TEST_DATABASE_URL', '')
ROUTES = Path(__file__).resolve().parents[1] / 'app/routes'


def route_query(filename, function):
    module = ast.parse((ROUTES/filename).read_text(encoding='utf-8'))
    node = next(n for n in module.body if isinstance(n, ast.FunctionDef) and n.name == function)
    return next(n.value.value for n in node.body if isinstance(n, ast.Assign)
                and any(isinstance(t, ast.Name) and t.id == 'query' for t in n.targets))


def dashboard_query():
    module = ast.parse((ROUTES/'dashboard_routes.py').read_text(encoding='utf-8'))
    node = next(
        n for n in module.body
        if isinstance(n, ast.FunctionDef) and n.name == 'dashboard_core'
    )
    for statement in node.body:
        if not (
            isinstance(statement, ast.Assign)
            and any(isinstance(target, ast.Name) and target.id == 'summary'
                    for target in statement.targets)
            and isinstance(statement.value, ast.Call)
        ):
            continue
        text_call = next(
            call for call in ast.walk(statement.value)
            if isinstance(call, ast.Call)
            and isinstance(call.func, ast.Name)
            and call.func.id == 'text'
        )
        return text_call.args[0].value
    raise AssertionError('dashboard summary SQL was not found')


@unittest.skipUnless(URL, 'Set local HEADMASTER_FILTER_TEST_DATABASE_URL')
class OptionalFilterSqlTests(unittest.TestCase):
    def setUp(self):
        url = make_url(URL)
        if url.host not in ('localhost','127.0.0.1') or url.database != 'student_timetable_test':
            raise RuntimeError('Tests require local student_timetable_test, never a deployed DB')
        self.engine = create_engine(URL)
        self.db = self.engine.connect()
        self.tenant_id = str(uuid4())
        self.other_tenant_id = str(uuid4())
        self.db.exec_driver_sql('''
            CREATE TEMP TABLE class_master (
                tenant_id uuid, class_id bigint, class_name text, section_name text,
                academic_year text, record_status text DEFAULT 'Active'
            );
            CREATE TEMP TABLE student_master (tenant_id uuid, student_id bigint, admission_no text, full_name text, class_id bigint,
                section text, roll_no text, student_phone text, student_email text,
                record_status text, is_active bool DEFAULT true);
            CREATE TEMP TABLE teacher_master (teacher_id bigint, tenant_id uuid, full_name text, subject_name text,
                class_id bigint, section_1 text, section_2 text, role text, email_id text, phone bigint, is_active bool);
            CREATE TEMP TABLE teacher_class_subject_map (assignment_id bigint, tenant_id uuid, teacher_id bigint,
                class_id bigint, subject_name text, academic_year text, is_class_teacher bool, is_active bool);
            CREATE TEMP TABLE subject_master (
                tenant_id uuid, class_id bigint, subject_name text, record_status text
            );
            CREATE TEMP TABLE parent_student_map (
                id bigint, tenant_id uuid, student_id bigint, parent_id bigint,
                relationship_type text
            );
            CREATE TEMP TABLE parent_master (
                tenant_id uuid, parent_id bigint, full_name text, phone text
            );
        ''')
        tenant_params = {
            "tenant_id": self.tenant_id,
            "other_tenant_id": self.other_tenant_id,
        }
        self.db.execute(
            text("""
                INSERT INTO class_master
                    (tenant_id, class_id, class_name, section_name, academic_year)
                VALUES
                    (:tenant_id, 18, '8', 'A', '2026-27'),
                    (:other_tenant_id, 18, 'Other school class', 'A', '2026-27')
            """),
            tenant_params,
        )
        self.db.execute(
            text("""
                INSERT INTO student_master
                    (tenant_id, student_id, admission_no, full_name, class_id, section,
                     roll_no, student_phone, student_email, record_status, is_active)
                VALUES
                    (:tenant_id, 1, 'A1', 'Test student', 18, 'A', '1', NULL, NULL, 'Active', true),
                    (:tenant_id, 4, 'A4', 'Student without parent', 18, 'A', '4', NULL, NULL, 'Active', true),
                    (:tenant_id, 2, 'A2', 'Inactive student', 18, 'A', '2', NULL, NULL, 'Inactive', true),
                    (:tenant_id, 3, 'A3', 'Unknown status student', 18, 'A', '3', NULL, NULL, NULL, true),
                    (:other_tenant_id, 1, 'B1', 'Other school student', 18, 'A', '1', NULL, NULL, 'Active', true)
            """),
            tenant_params,
        )
        self.db.execute(
            text("""
                INSERT INTO parent_master VALUES
                    (:tenant_id, 21, 'Guardian One', '111'),
                    (:tenant_id, 22, 'Parent One', '222'),
                    (:tenant_id, 23, 'Parent Two', '333')
            """),
            tenant_params,
        )
        self.db.execute(
            text("""
                INSERT INTO parent_student_map VALUES
                    (1, :tenant_id, 1, 21, 'guardian'),
                    (2, :tenant_id, 1, 22, 'parent'),
                    (3, :tenant_id, 1, 23, 'parent')
            """),
            tenant_params,
        )
        self.db.execute(
            text("""
                INSERT INTO teacher_master VALUES
                    (1, :tenant_id, 'Test teacher', 'Science', 18, 'A', NULL, 'Teacher', NULL, NULL, true),
                    (2, :tenant_id, 'Inactive teacher', 'Science', 18, 'A', NULL, 'Teacher', NULL, NULL, false),
                    (3, :tenant_id, 'Unknown status teacher', 'Science', 18, 'A', NULL, 'Teacher', NULL, NULL, NULL),
                    (1, :other_tenant_id, 'Other school teacher', 'Science', 18, 'A', NULL, 'Teacher', NULL, NULL, true)
            """),
            tenant_params,
        )
        self.db.execute(
            text("""
                INSERT INTO subject_master VALUES
                    (:tenant_id, 18, 'Science', 'Active'),
                    (:other_tenant_id, 18, 'Science', 'Active')
            """),
            tenant_params,
        )
        self.db.execute(
            text("""
                INSERT INTO teacher_class_subject_map VALUES
                    (1, :tenant_id, 1, 18, 'Science', '2026-27', false, true),
                    (2, :other_tenant_id, 1, 18, 'Science', '2026-27', false, true)
            """),
            tenant_params,
        )

    def tearDown(self):
        self.db.close()
        self.engine.dispose()

    def test_students_without_filters_and_with_matching_and_nonmatching_filters(self):
        query = text(route_query('student_routes.py','get_students'))
        for values, count in [({'class_name':None,'section':None},2),
                              ({'class_name':'8','section':'A'},2),
                              ({'class_name':'8','section':'B'},0)]:
            with self.subTest(values=values):
                result = self.db.execute(
                    query,
                    {"tenant_id": self.tenant_id, **values},
                ).mappings().all()
                self.assertEqual(len(result), count)
                students = {row["student_id"]: row for row in result}
                if values["class_name"] is None or values["section"] == "A":
                    self.assertEqual(students[1]["parent_name"], "Parent One")
                    self.assertEqual(students[1]["parent_phone"], "222")
                    self.assertEqual(students[4]["parent_name"], "-")
                    self.assertEqual(students[4]["parent_phone"], "-")

    def test_teachers_without_subject_and_with_subject_filter(self):
        # Keep the production SQL intact apart from directing explicit public
        # relation names to this connection's temporary fixture namespace.
        query = text(route_query('teacher_routes.py','get_teachers').replace('public.','pg_temp.'))
        for values, count in [({'teacher_type':'all','subject':None},1),
                              ({'teacher_type':'subject','subject':'Science'},1),
                              ({'teacher_type':'subject','subject':'Maths'},0)]:
            with self.subTest(values=values):
                result = self.db.execute(
                    query,
                    {"tenant_id": self.tenant_id, **values},
                ).mappings().all()
                self.assertEqual(len(result), count)
                self.assertTrue(
                    all(row["full_name"] == "Test teacher" for row in result)
                )

    def test_dashboard_kpis_count_active_records_and_distinct_classes_by_tenant(self):
        source = dashboard_query()
        patterns = {
            "students": r"\((SELECT COUNT\(\*\).*?)\)\s+AS total_students",
            "teachers": r"\((SELECT COUNT\(\*\).*?)\)\s+AS total_teachers",
            "classes": r"\((SELECT COUNT\(DISTINCT c\.class_id\).*?)\)\s+AS total_classes",
        }

        for label, pattern in patterns.items():
            with self.subTest(table=label):
                match = re.search(pattern, source, re.DOTALL)
                self.assertIsNotNone(match)
                query = text(match.group(1).replace("public.", ""))
                own_count = self.db.execute(
                    query, {"tenant_id": self.tenant_id}
                ).scalar_one()
                other_count = self.db.execute(
                    query, {"tenant_id": self.other_tenant_id}
                ).scalar_one()
                self.assertEqual(own_count, 2 if label == "students" else 1)
                self.assertEqual(other_count, 1)
