from fastapi import FastAPI, Depends
from .auth.headmaster_session import require_headmaster_session
from fastapi.middleware.cors import CORSMiddleware
from saraswati_tenant import SchoolMiddleware

from .routes import (
    student_routes,
    teacher_routes,
    dashboard_routes,
    notification_routes,
    class_teachers,
    headmaster_routes,
    function_routes,
    tours_routes,
    school_routes,
    sso_routes,
    teacher_performance_routes,
    student_results_routes,
    other_users_routes,
    platform_activity_routes,
)

app = FastAPI(title="School Management API")

app.add_middleware(SchoolMiddleware)

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

app.include_router(student_routes.router, prefix="/students", tags=["Students"],  dependencies=[Depends(require_headmaster_session)],)
app.include_router(teacher_routes.router, prefix="/teachers", tags=["Teachers"], dependencies=[Depends(require_headmaster_session)],)
app.include_router(dashboard_routes.router, prefix="/dashboard", tags=["Dashboard"], dependencies=[Depends(require_headmaster_session)],)
app.include_router(class_teachers.router, prefix="/class-teachers", tags=["Class Teachers"], dependencies=[Depends(require_headmaster_session)],)
app.include_router(headmaster_routes.router, prefix="/headmaster", tags=["Headmaster"], dependencies=[Depends(require_headmaster_session)],)
app.include_router(platform_activity_routes.router, prefix="/headmaster", tags=["Platform Activity"], dependencies=[Depends(require_headmaster_session)],)
app.include_router(notification_routes.router, prefix="/notifications", tags=["Notifications"], dependencies=[Depends(require_headmaster_session)],)
app.include_router(function_routes.router, prefix="/functions", tags=["Functions"], dependencies=[Depends(require_headmaster_session)],)
app.include_router(tours_routes.router, prefix="/tours", tags=["Tours"], dependencies=[Depends(require_headmaster_session)],)
app.include_router(school_routes.router, tags=["School"],)
app.include_router(
    teacher_performance_routes.router,
    prefix="/headmaster",
    tags=["Teacher Performance"],
     dependencies=[Depends(require_headmaster_session)],
)
app.include_router(
    student_results_routes.router,
    prefix="/headmaster",
    tags=["Student Results"],
    dependencies=[Depends(require_headmaster_session)],
)
app.include_router(
    other_users_routes.router,
    prefix="/headmaster",
    tags=["Other Users"],
    dependencies=[Depends(require_headmaster_session)],
)
# No prefix: the login app is given this service's full URL in
# SGS_HEADMASTER_SSO_URL, and the other roles' endpoints sit at the root of
# their own service too.
app.include_router(sso_routes.router, tags=["SSO"])

@app.get("/")
def home():
    return {"message": "Backend running successfully"}