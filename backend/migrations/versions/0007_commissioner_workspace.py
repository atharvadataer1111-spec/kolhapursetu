"""commissioner workspace

The Commissioner works on the SAME coordination tasks as the Mayor and the Deputy Mayor: no task, complaint,
idea or Jan Awaaz record is copied. This adds only what the existing records could not hold yet:

  - mayor_platform_tasks.sender_profile        which workspace sent the task (every existing task: 'mayor')
  - mayor_platform_tasks.sender_authorization_id  the authorisation it was sent with (NULL for existing tasks:
                                               it was not recorded then, and it is not guessed now)
  - mayor_platform_tasks.parent_task_id        a departmental task created to carry out a leadership task
  - twelve task categories for the Commissioner's departmental tasks
  - task events 'delegated' and 'escalated'
  - profile type 'department': a department desk (one civic_departments row, no person). representative_id
    becomes nullable for it only; every existing authorisation keeps its person.
  - notification audience 'commissioner'
  - deputy_submissions.sender_profile (existing rows: 'deputy_mayor'), department_id and project_id, and the
    kinds finding, verification_flag, department_summary, escalation

Every existing row stays as it is.

Downgrade: refused while any record uses something only this revision can hold (a department desk, a task
sent from another workspace, a linked task, a Commissioner submission). Nothing is deleted to make it fit:
restore the backup taken before the upgrade instead.

Revision ID: 0007
Revises: 0006
Create Date: 2026-12-28 15:00:00+00:00
"""
from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = '0007'
down_revision: str | None = '0006'
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

OLD_TYPES = ("'platform_task', 'explanation_request', 'progress_report_request', 'inspection_request', 'ward_survey_request', "
             "'department_coordination', 'coordination_message', 'feasibility_assessment'")
NEW_TYPES = OLD_TYPES + (", 'complaint_investigation', 'field_inspection', 'maintenance_work', 'public_health_work', 'water_supply_work', "
                         "'drainage_work', 'road_repair', 'sanitation_work', 'street_lighting_work', 'department_report', 'department_survey', "
                         "'admin_coordination'")
OLD_EVENTS = "('created', 'status', 'response', 'attachment', 'note', 'acknowledged', 'priority', 'extension')"
NEW_EVENTS = "('created', 'status', 'response', 'attachment', 'note', 'acknowledged', 'priority', 'extension', 'delegated', 'escalated')"
OLD_PROFILES = "('mayor', 'deputy_mayor', 'commissioner', 'nagarsevak')"
NEW_PROFILES = "('mayor', 'deputy_mayor', 'commissioner', 'nagarsevak', 'department')"
OLD_KINDS = "('observation', 'recommendation', 'priority_request', 'feasibility_request', 'clarification')"
NEW_KINDS = ("('observation', 'recommendation', 'priority_request', 'feasibility_request', 'clarification', 'finding', 'verification_flag', "
             "'department_summary', 'escalation')")


def _recheck(table: str, name: str, condition: str) -> None:
    op.execute(f"ALTER TABLE {table} DROP CONSTRAINT ck_{table}_{name}")
    op.execute(f"ALTER TABLE {table} ADD CONSTRAINT ck_{table}_{name} CHECK ({condition})")


def upgrade() -> None:
    # ---- department desks
    op.add_column('profile_authorizations', sa.Column('department_id', sa.Integer(), nullable=True))
    op.create_foreign_key(op.f('fk_profile_authorizations_department_id_civic_departments'), 'profile_authorizations', 'civic_departments',
                          ['department_id'], ['id'], ondelete='RESTRICT')
    op.alter_column('profile_authorizations', 'representative_id', existing_type=sa.Integer(), nullable=True)
    _recheck('profile_authorizations', 'profile_type_valid', f"profile_type IN {NEW_PROFILES}")
    _recheck('profile_authorizations', 'office_matches_type', "(profile_type IN ('nagarsevak', 'department')) = (office_code IS NULL)")
    op.create_check_constraint(op.f('ck_profile_authorizations_department_matches_type'), 'profile_authorizations',
                               "(profile_type = 'department') = (department_id IS NOT NULL)")
    op.create_check_constraint(op.f('ck_profile_authorizations_person_matches_type'), 'profile_authorizations',
                               "(profile_type = 'department') = (representative_id IS NULL)")
    op.drop_index('uq_profile_authorizations_active', table_name='profile_authorizations')
    op.execute("CREATE UNIQUE INDEX uq_profile_authorizations_active ON profile_authorizations "
               "(user_id, profile_type, representative_id, department_id) NULLS NOT DISTINCT WHERE revoked_at IS NULL")

    # ---- who sent a task, and the task it carries out
    op.add_column('mayor_platform_tasks', sa.Column('sender_profile', sa.String(length=20), server_default='mayor', nullable=False))
    op.add_column('mayor_platform_tasks', sa.Column('sender_authorization_id', sa.Integer(), nullable=True))
    op.add_column('mayor_platform_tasks', sa.Column('parent_task_id', sa.Uuid(), nullable=True))
    op.create_foreign_key(op.f('fk_mayor_platform_tasks_sender_authorization_id_profile_authorizations'), 'mayor_platform_tasks',
                          'profile_authorizations', ['sender_authorization_id'], ['id'], ondelete='RESTRICT')
    op.create_foreign_key(op.f('fk_mayor_platform_tasks_parent_task_id_mayor_platform_tasks'), 'mayor_platform_tasks', 'mayor_platform_tasks',
                          ['parent_task_id'], ['id'], ondelete='RESTRICT')
    op.create_check_constraint(op.f('ck_mayor_platform_tasks_sender_profile_valid'), 'mayor_platform_tasks',
                               "sender_profile IN ('mayor', 'deputy_mayor', 'commissioner')")
    op.create_check_constraint(op.f('ck_mayor_platform_tasks_parent_not_self'), 'mayor_platform_tasks', 'parent_task_id IS NULL OR parent_task_id <> id')
    _recheck('mayor_platform_tasks', 'request_type_valid', f"request_type IN ({NEW_TYPES})")
    op.create_index('ix_mayor_platform_tasks_sender', 'mayor_platform_tasks', ['sender_profile', 'status'], unique=False)
    op.create_index('ix_mayor_platform_tasks_parent', 'mayor_platform_tasks', ['parent_task_id'], unique=False)
    _recheck('mayor_task_events', 'kind_valid', f"kind IN {NEW_EVENTS}")

    # ---- the Commissioner's notifications (categories already exist)
    _recheck('mayor_notifications', 'audience_valid', "audience IN ('mayor', 'deputy_mayor', 'commissioner')")

    # ---- submissions to the Mayor from the Commissioner too
    op.add_column('deputy_submissions', sa.Column('sender_profile', sa.String(length=20), server_default='deputy_mayor', nullable=False))
    op.add_column('deputy_submissions', sa.Column('department_id', sa.Integer(), nullable=True))
    op.add_column('deputy_submissions', sa.Column('project_id', sa.Integer(), nullable=True))
    op.create_foreign_key(op.f('fk_deputy_submissions_department_id_civic_departments'), 'deputy_submissions', 'civic_departments',
                          ['department_id'], ['id'], ondelete='RESTRICT')
    op.create_foreign_key(op.f('fk_deputy_submissions_project_id_development_projects'), 'deputy_submissions', 'development_projects',
                          ['project_id'], ['id'], ondelete='RESTRICT')
    op.create_check_constraint(op.f('ck_deputy_submissions_sender_profile_valid'), 'deputy_submissions',
                               "sender_profile IN ('deputy_mayor', 'commissioner')")
    _recheck('deputy_submissions', 'one_record', 'num_nonnulls(complaint_id, idea_id, issue_id, group_id, department_id, project_id) = 1')
    _recheck('deputy_submissions', 'kind_valid', f"kind IN {NEW_KINDS}")


def downgrade() -> None:
    conn = op.get_bind()
    blocking = {
        "department desk authorisations": "SELECT count(*) FROM profile_authorizations WHERE profile_type = 'department'",
        "tasks not sent by the Mayor": "SELECT count(*) FROM mayor_platform_tasks WHERE sender_profile <> 'mayor'",
        "linked tasks": "SELECT count(*) FROM mayor_platform_tasks WHERE parent_task_id IS NOT NULL",
        "Commissioner submissions": "SELECT count(*) FROM deputy_submissions WHERE sender_profile <> 'deputy_mayor' "
                                    "OR department_id IS NOT NULL OR project_id IS NOT NULL",
        "new task categories": f"SELECT count(*) FROM mayor_platform_tasks WHERE request_type NOT IN ({OLD_TYPES})",
        "new event kinds": f"SELECT count(*) FROM mayor_task_events WHERE kind NOT IN {OLD_EVENTS}",
        "new submission kinds": f"SELECT count(*) FROM deputy_submissions WHERE kind NOT IN {OLD_KINDS}",
        "Commissioner notifications": "SELECT count(*) FROM mayor_notifications WHERE audience = 'commissioner'",
    }
    found = {name: n for name, q in blocking.items() if (n := conn.execute(sa.text(q)).scalar())}
    if found:
        raise RuntimeError(f"Downgrade refused: these records exist only in revision 0007: {found}. Restore the backup taken before the upgrade.")

    _recheck('deputy_submissions', 'kind_valid', f"kind IN {OLD_KINDS}")
    _recheck('deputy_submissions', 'one_record', 'num_nonnulls(complaint_id, idea_id, issue_id, group_id) = 1')
    op.drop_constraint(op.f('ck_deputy_submissions_sender_profile_valid'), 'deputy_submissions', type_='check')
    op.drop_constraint(op.f('fk_deputy_submissions_project_id_development_projects'), 'deputy_submissions', type_='foreignkey')
    op.drop_constraint(op.f('fk_deputy_submissions_department_id_civic_departments'), 'deputy_submissions', type_='foreignkey')
    op.drop_column('deputy_submissions', 'project_id')
    op.drop_column('deputy_submissions', 'department_id')
    op.drop_column('deputy_submissions', 'sender_profile')

    _recheck('mayor_notifications', 'audience_valid', "audience IN ('mayor', 'deputy_mayor')")

    _recheck('mayor_task_events', 'kind_valid', f"kind IN {OLD_EVENTS}")
    op.drop_index('ix_mayor_platform_tasks_parent', table_name='mayor_platform_tasks')
    op.drop_index('ix_mayor_platform_tasks_sender', table_name='mayor_platform_tasks')
    _recheck('mayor_platform_tasks', 'request_type_valid', f"request_type IN ({OLD_TYPES})")
    op.drop_constraint(op.f('ck_mayor_platform_tasks_parent_not_self'), 'mayor_platform_tasks', type_='check')
    op.drop_constraint(op.f('ck_mayor_platform_tasks_sender_profile_valid'), 'mayor_platform_tasks', type_='check')
    op.drop_constraint(op.f('fk_mayor_platform_tasks_parent_task_id_mayor_platform_tasks'), 'mayor_platform_tasks', type_='foreignkey')
    op.drop_constraint(op.f('fk_mayor_platform_tasks_sender_authorization_id_profile_authorizations'), 'mayor_platform_tasks', type_='foreignkey')
    op.drop_column('mayor_platform_tasks', 'parent_task_id')
    op.drop_column('mayor_platform_tasks', 'sender_authorization_id')
    op.drop_column('mayor_platform_tasks', 'sender_profile')

    op.execute("DROP INDEX uq_profile_authorizations_active")
    op.create_index('uq_profile_authorizations_active', 'profile_authorizations', ['user_id', 'profile_type', 'representative_id'], unique=True,
                    postgresql_where=sa.text('revoked_at IS NULL'))
    op.drop_constraint(op.f('ck_profile_authorizations_person_matches_type'), 'profile_authorizations', type_='check')
    op.drop_constraint(op.f('ck_profile_authorizations_department_matches_type'), 'profile_authorizations', type_='check')
    _recheck('profile_authorizations', 'office_matches_type', "(profile_type = 'nagarsevak') = (office_code IS NULL)")
    _recheck('profile_authorizations', 'profile_type_valid', f"profile_type IN {OLD_PROFILES}")
    op.alter_column('profile_authorizations', 'representative_id', existing_type=sa.Integer(), nullable=False)
    op.drop_constraint(op.f('fk_profile_authorizations_department_id_civic_departments'), 'profile_authorizations', type_='foreignkey')
    op.drop_column('profile_authorizations', 'department_id')
