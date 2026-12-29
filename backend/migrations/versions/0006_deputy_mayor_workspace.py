"""deputy mayor workspace

The Deputy Mayor works on the SAME coordination tasks the Mayor creates: no task is copied. This adds only
what those records could not hold yet:

  - mayor_platform_tasks.acknowledged_at   when the recipient acknowledged receipt
  - mayor_task_events.details              structured facts of an event (old/new priority, old/new due date)
  - new event kinds  acknowledged, priority, extension
  - new response kinds  observation, extension_request
  - mayor_notifications.audience           whose workspace a notification belongs to (Mayor or Deputy Mayor)
  - new notification categories for the Deputy Mayor, and deputy_submission for the Mayor
  - deputy_submissions                     observations and recommendations the Deputy Mayor sends to the Mayor

Every existing row stays as it is (existing notifications get audience 'mayor').

Downgrade: the previous checks are put back as NOT VALID, so rows written with the new kinds are kept
(events and responses are append-only); notifications of the Deputy Mayor's workspace are removed,
because without the audience column they would appear in the Mayor's list.

Revision ID: 0006
Revises: 0005
Create Date: 2026-12-28 12:00:00+00:00
"""
from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision: str = '0006'
down_revision: str | None = '0005'
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

OLD_EVENTS = "('created', 'status', 'response', 'attachment', 'note')"
NEW_EVENTS = "('created', 'status', 'response', 'attachment', 'note', 'acknowledged', 'priority', 'extension')"
OLD_RESPONSES = "('explanation', 'progress_update', 'completion_report', 'survey_response', 'information_request')"
NEW_RESPONSES = "('explanation', 'progress_update', 'completion_report', 'survey_response', 'information_request', 'observation', 'extension_request')"
OLD_CATEGORIES = ("'vimp_issue', 'urgent_complaint', 'overdue_complaint', 'recurring_problem', 'task_response', 'task_overdue', 'new_idea', "
                  "'relevant_idea', 'survey_response', 'announcement'")
NEW_CATEGORIES = OLD_CATEGORIES + (", 'deputy_submission', 'task_assigned', 'task_urgent', 'task_deadline', 'task_returned', 'task_reviewed', "
                                   "'task_instruction', 'task_answer', 'extension_decision'")


def _recheck(table: str, name: str, condition: str, *, not_valid: bool = False) -> None:
    op.execute(f"ALTER TABLE {table} DROP CONSTRAINT ck_{table}_{name}")
    op.execute(f"ALTER TABLE {table} ADD CONSTRAINT ck_{table}_{name} CHECK ({condition})" + (" NOT VALID" if not_valid else ""))


def upgrade() -> None:
    op.add_column('mayor_platform_tasks', sa.Column('acknowledged_at', sa.DateTime(timezone=True), nullable=True))
    op.add_column('mayor_task_events', sa.Column('details', postgresql.JSONB(astext_type=sa.Text()), nullable=True))
    _recheck('mayor_task_events', 'kind_valid', f"kind IN {NEW_EVENTS}")
    _recheck('mayor_task_responses', 'kind_valid', f"kind IN {NEW_RESPONSES}")

    op.add_column('mayor_notifications', sa.Column('audience', sa.String(length=15), server_default='mayor', nullable=False))
    op.create_check_constraint(op.f('ck_mayor_notifications_audience_valid'), 'mayor_notifications', "audience IN ('mayor', 'deputy_mayor')")
    _recheck('mayor_notifications', 'category_valid', f"category IN ({NEW_CATEGORIES})")
    op.create_index('ix_mayor_notifications_audience_unread', 'mayor_notifications', ['audience', 'read_at', 'id'], unique=False)

    op.create_table('deputy_submissions',
    sa.Column('id', sa.Integer(), nullable=False),
    sa.Column('kind', sa.String(length=20), nullable=False),
    sa.Column('complaint_id', sa.Uuid(), nullable=True),
    sa.Column('idea_id', sa.Uuid(), nullable=True),
    sa.Column('issue_id', sa.Uuid(), nullable=True),
    sa.Column('group_id', sa.Integer(), nullable=True),
    sa.Column('body', sa.Text(), nullable=False),
    sa.Column('authorization_id', sa.Integer(), nullable=False),
    sa.Column('submitted_by_id', sa.Uuid(), nullable=False),
    sa.Column('status', sa.String(length=10), server_default='submitted', nullable=False),
    sa.Column('mayor_reply', sa.Text(), nullable=True),
    sa.Column('reviewed_at', sa.DateTime(timezone=True), nullable=True),
    sa.Column('reviewed_by_id', sa.Uuid(), nullable=True),
    sa.Column('created_at', sa.DateTime(timezone=True), server_default=sa.text('now()'), nullable=False),
    sa.CheckConstraint("kind IN ('observation', 'recommendation', 'priority_request', 'feasibility_request', 'clarification')", name=op.f('ck_deputy_submissions_kind_valid')),
    sa.CheckConstraint("status IN ('submitted', 'reviewed')", name=op.f('ck_deputy_submissions_status_valid')),
    sa.CheckConstraint('num_nonnulls(complaint_id, idea_id, issue_id, group_id) = 1', name=op.f('ck_deputy_submissions_one_record')),
    sa.CheckConstraint("(status = 'reviewed') = (reviewed_at IS NOT NULL)", name=op.f('ck_deputy_submissions_reviewed_has_date')),
    sa.ForeignKeyConstraint(['authorization_id'], ['profile_authorizations.id'], name=op.f('fk_deputy_submissions_authorization_id_profile_authorizations'), ondelete='RESTRICT'),
    sa.ForeignKeyConstraint(['complaint_id'], ['complaints.id'], name=op.f('fk_deputy_submissions_complaint_id_complaints'), ondelete='RESTRICT'),
    sa.ForeignKeyConstraint(['group_id'], ['mayor_problem_groups.id'], name=op.f('fk_deputy_submissions_group_id_mayor_problem_groups'), ondelete='RESTRICT'),
    sa.ForeignKeyConstraint(['idea_id'], ['ideas.id'], name=op.f('fk_deputy_submissions_idea_id_ideas'), ondelete='RESTRICT'),
    sa.ForeignKeyConstraint(['issue_id'], ['civic_issues.id'], name=op.f('fk_deputy_submissions_issue_id_civic_issues'), ondelete='RESTRICT'),
    sa.ForeignKeyConstraint(['reviewed_by_id'], ['users.id'], name=op.f('fk_deputy_submissions_reviewed_by_id_users'), ondelete='RESTRICT'),
    sa.ForeignKeyConstraint(['submitted_by_id'], ['users.id'], name=op.f('fk_deputy_submissions_submitted_by_id_users'), ondelete='RESTRICT'),
    sa.PrimaryKeyConstraint('id', name=op.f('pk_deputy_submissions'))
    )
    op.create_index('ix_deputy_submissions_status', 'deputy_submissions', ['status', 'id'], unique=False)


def downgrade() -> None:
    op.drop_index('ix_deputy_submissions_status', table_name='deputy_submissions')
    op.drop_table('deputy_submissions')
    op.drop_index('ix_mayor_notifications_audience_unread', table_name='mayor_notifications')
    op.execute("DELETE FROM mayor_notifications WHERE audience <> 'mayor'")
    _recheck('mayor_notifications', 'category_valid', f"category IN ({OLD_CATEGORIES})", not_valid=True)
    op.drop_constraint(op.f('ck_mayor_notifications_audience_valid'), 'mayor_notifications', type_='check')
    op.drop_column('mayor_notifications', 'audience')
    _recheck('mayor_task_responses', 'kind_valid', f"kind IN {OLD_RESPONSES}", not_valid=True)
    _recheck('mayor_task_events', 'kind_valid', f"kind IN {OLD_EVENTS}", not_valid=True)
    op.drop_column('mayor_task_events', 'details')
    op.drop_column('mayor_platform_tasks', 'acknowledged_at')
