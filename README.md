# CGV 지점별 경품 안내

Windows 듀얼 모니터 환경을 위한 경품 관리·전시 도구입니다. 관리 화면에서
영화·경품·재고 정보를 수정하면 보조 모니터의 전시 화면에 즉시 반영됩니다.

## EXE 없는 경량 구조

- 정적 Vite + React 화면
- Windows PowerShell 5.1 로컬 서버(`127.0.0.1:3210`)
- 기존 `%LOCALAPPDATA%\CGVGiftDisplay\inventory.db` SQLite 데이터 호환
- 설치된 Microsoft Edge 또는 Google Chrome을 앱·키오스크 모드로 사용
- 운영 패키지에 자체 EXE, Node.js, npm, Tauri, 브라우저 엔진을 포함하지 않음
- Windows 내장 `winsqlite3.dll`로 기존 SQLite 파일을 직접 사용
- Windows CI에서 압축 해제 용량 10 MiB 이하와 서버 준비 3초 이하 검증

ZIP을 풀고 배치 파일을 실행하면 Windows PowerShell 서버와 관리 창이 열립니다.
관리와 전시는 설치된 브라우저를 사용합니다. 경품 조회만 전용 WebView2에서 실행합니다.

## 주요 기능

- 손잡이로 경품 순서 변경 및 전시 화면에서 같은 영화명 자동 병합
- 영화명, 관람 포맷, 경품명, 재고 현황 관리
- 시작일·종료일·표시 요일에 따른 자동 노출
- 8행 초과 시 자동 페이지 전환
- 보조 모니터 전체화면·항상 위 전시
- 관리 화면의 수정 사항을 전시 화면에 즉시 동기화
- SQLite 자동 저장과 기존 데이터 호환
- 저장 실패·저장 충돌 표시와 수정 내용 보존, 삭제 되돌리기
- 매일 자동 SQLite 백업(최근 14일)
- 전시 화면 응답 감시와 로컬 서버 자동 재시작

## v1.8.1 지점별 경품 연동

- 관리 창에서 직접 확장을 로드하던 방식을 변경했습니다. Edge의 개발자 모드를 켜거나 별도로 확장을 설치할 필요가 없습니다. 조회할 때 PowerShell 서버가 별도 STA 스레드에서 [WebView2 공식 확장 API](https://learn.microsoft.com/en-us/dotnet/api/microsoft.web.webview2.core.corewebview2profile.addbrowserextensionasync)로 앱 전용 모듈을 엽니다.
- 조회 프로필은 `%LOCALAPPDATA%\CGVGiftDisplay\catalog-webview2`입니다. 관리·전시 프로필과 SQLite 저장 경로는 그대로 유지합니다. 서버는 저장된 운영 지점을 대조하고, 전용 헤더와 출처를 검사한 뒤 한 번에 하나의 조회만 실행합니다.

- **지점 선택**에서 영화관 이름이나 코드로 검색합니다. [CGV 찾기](https://cgv.co.kr/cnm/findCgv)의 영화관 상세 페이지를 참고한 150개 지점의 검색 목록은 운영 여부를 보장하지 않습니다. 누락된 지점은 공식 상세 주소와 지점명으로 추가할 수 있습니다.
- 화면과 서버가 같은 지점의 연동 키만 허용합니다. 확장은 대상 지점 코드, 표시 이름과 상품 번호를 대조합니다. 조회에 실패하면 기존 값을 유지합니다.
- 기존 구로 데이터와 설정 키를 그대로 지원합니다. 선택한 지점의 경품과 설정은 문서 최상위에, 다른 지점의 데이터는 같은 SQLite 문서의 `profiles` 배열에 저장합니다. 저장·충돌 처리·복원은 모든 지점에 함께 적용됩니다. 지점마다 보관함 포함 최대 500개, 전체 문서 최대 2,000,000바이트입니다.
- 관리 창이 열려 있을 때 선택한 한 지점의 수동 조회 또는 10분 자동 연동이 가능합니다.
- 경품 목록 → 상품 번호 → 지점별 상태 순으로 조회합니다. 확장은 고정된 CGV 읽기 요청만 사용합니다. 상품 번호와 이름은 서버 메모리에서 최대 1시간 재사용하며 재고는 매번 조회합니다.
- 신규 경품 자동 등록은 기본으로 꺼져 있습니다. 켜면 수동 및 정기 조회 모두에 적용됩니다. 종료일 다음 날부터 3일이 지나면 보관함에서 관리합니다. 수동 수정은 필드별로 고정되며 원본과 분리해 저장합니다. 저장은 기존 리비전·백업 절차를 이용합니다.
- 수동 관리와 전시는 인터넷 없이 작동합니다. 자동 조회에는 Microsoft Edge WebView2 런타임과 인터넷 연결이 필요합니다. 공개 화면의 응답 형식이나 운영 정책이 바뀌면 연동이 중단될 수 있습니다.
- 세부 절차는 [사용 설명서](README_사용법.md)를 참고하세요. CI는 모의 응답만 사용하며 실시간 검증은 별도 데이터 폴더에서 수행합니다.

## v1.5.1 데이터 보호

- 모든 저장은 서버가 관리하는 리비전을 기준으로 하며, 다른 창에서 먼저 저장된
  내용은 덮어쓰지 않고 HTTP 409로 거절합니다. 관리 화면은 두 버전을 모두 보관한
  채 운영자가 선택하도록 안내합니다.
- 서버에 연결할 수 없는 동안의 수정 내용은 PC에 보관되어 자동으로 다시
  저장됩니다. 데이터를 읽지 못한 상태에서는 저장하지 않습니다.
- 이 프로그램의 화면이 아닌 다른 웹사이트의 요청은 거절합니다.
- v1.5.0 이하의 `inventory.db`는 처음 실행할 때 그대로 변환되며 초기화가
  필요 없습니다.

자세한 동작과 한계는 [docs/data-integrity.md](docs/data-integrity.md), 운영자용
안내는 [README_사용법.md](README_사용법.md)를 참고하세요.

## Windows에서 실행

1. [Releases](../../releases)에서 최신 `windows-x64` ZIP을 받습니다.
2. ZIP을 원하는 폴더에 완전히 압축 해제합니다.
3. `start-local.bat`를 실행합니다.
4. 관리 화면 오른쪽 위의 **전시 화면 열기**를 누릅니다.

관리자 권한, 자체 EXE 실행 허용, Node.js 설치는 필요하지 않습니다. Windows 10
버전 1511 이상과 Windows PowerShell 5.1을 대상으로 합니다. Edge가 기본값이며
Chrome으로 바꾸는 방법은 아래에 있습니다.

## Edge 또는 Chrome 선택

패키지 루트의 `browser-settings.json`을 메모장으로 엽니다.

    {
      "browser": "edge",
      "executablePath": ""
    }

- Edge: `"browser": "edge"`
- Chrome: `"browser": "chrome"`
- 비표준 설치 경로: `executablePath`에 실행 파일의 전체 경로 지정

예를 들어 Chrome 경로를 직접 지정하려면 JSON의 역슬래시를 두 번 씁니다.

    {
      "browser": "chrome",
      "executablePath": "D:\\Apps\\Chrome\\chrome.exe"
    }

관리 화면과 보조 화면은 항상 이 설정을 함께 사용합니다.

## 데이터 보존과 초기화

관리 데이터는 다음 파일에 저장됩니다.

    %LOCALAPPDATA%\CGVGiftDisplay\inventory.db

새 버전의 ZIP으로 교체해도 데이터는 유지됩니다. 매일 그날 첫 변경 직전의 상태가
다음 위치에 SQLite 파일로 자동 백업되며 최근 14일분을 보관합니다.

    %LOCALAPPDATA%\CGVGiftDisplay\backups\inventory-YYYYMMDD.db

`reset-data.bat`는 확인 문구를 입력한 경우에만 운영 데이터를 초기화하며 백업
폴더는 남겨 둡니다. `clean-uninstall.bat`는 운영 데이터, 백업, CGV 전용 브라우저
프로필(보관된 버전 포함)까지 제거하므로 필요한 파일을 먼저 복사해 두세요. 백업에서
복원하는 방법은 사용 설명서에 있습니다.

## 개발 및 검증

Node.js는 프런트엔드 빌드 PC에서만 필요하며 운영 ZIP에는 포함되지 않습니다.

    npm ci
    npm run lint
    npm test

배포 폴더에 `extension`과 `scripts/catalog-worker.ps1`을 포함하고 `scripts/package-webview2.ps1 -PackageDirectory <배포 폴더>`를 실행합니다. 이 빌드 단계에서 공식 NuGet SDK의 체크섬을 확인하고 x64 로더, .NET Framework용 Core DLL, 라이선스와 고지문을 복사합니다. `tests/windows/verify-catalog.mjs`는 외부 요청 없이 별도 포트와 임시 DB에서 실제 WebView2를 두 번 실행합니다.

Windows 워크플로는 PowerShell 5.1에서 패키지 자체를 실행해
`tests/windows/verify-runtime.ps1`로 v1.5.0 데이터 변환, 리비전 충돌(409),
출처 검사, SQLite 백업과 복원, 재시작, UTF-8 한글을 확인하고, 서버 준비 시간,
10 MiB 제한 및 EXE/Node/Tauri 미포함을 검사합니다. 실제 물리적 듀얼 모니터의 창 위치는 릴리즈 배포 전 Windows
운영 PC에서 최종 확인해야 합니다.

나눔 글꼴의 저작권과 재배포 조건은
`public/fonts/LICENSE-NANUM-FONT.txt`를 확인하세요. CGV 명칭과 로고 사용 권한은
실제 운영 주체가 별도로 확인해야 합니다.
